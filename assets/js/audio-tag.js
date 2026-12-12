/* ===== audio-tag.js —— 音频文件头解析（内嵌封面 / 标题 / 歌手 / 专辑 / 纯文本歌词）=====
   谁在用：
     - assets/js/article-audio.js —— 文章页音频卡片，三层来源里的第 ① 层（内嵌 tag）
     - assets/js/blog-ui.js      —— 发帖页图库：音频格子显示封面 + 标题 / 歌手

   ★ 为什么单独抽成一个文件（别再抄回 article-audio.js）：
     这段解析器原来长在 article-audio.js 里，而那个文件开头有
       `var ARTICLE = document.querySelector('.article'); if (!ARTICLE) return;`
     —— 图库所在的发帖页 / 后台没有 .article，整个文件直接退出，解析器根本不存在。
     所以图库里的音频永远只有「一个图标 + 扩展名」，自带封面和 tag 的歌完全呈现不出来。
     抽到这里 + 由 _middleware.js 全站注入（排在 article-audio.js 之前）之后，
     哪个页面都能用，而且解析器只有这一份。

   抓取策略（★ 别改回「一律拉前 512KB」）：
     ① 先只取 **16 字节** 判容器格式 —— 裸 MPEG / WAV / OGG / webm 这类解析不出 tag 的
        文件到此为止，只花 16 字节（仓库里 45 个评论语音 webm 就是这一类）；
     ② ID3v2：16 字节里已经带着 tag 总长度，再取「0 .. 10+tagSize」这一段（一般几百 KB），
        然后解析；
     ③ MP4 / FLAC：tag 位置不固定（moov / PICTURE 块可能在后面），仍取前 512KB。
     ★ 任何情况下都不整首下载：服务器忽略 Range 时用流式读取在 max 字节处收手。
     ★ 结果按 URL 缓存（连 in-flight 的 Promise 一起缓存）：图库每次搜索 / 切标签都会
       重建 DOM，没有这层缓存就会把同样的文件反复拉一遍。

   调试：控制台 `window.__xaTag.read('<音频URL>')` 看某首歌到底解析出了什么；
        想看到失败原因：`window.__xaTagDebug = 1` 再读。 */
(function () {
  'use strict';
  if (window.__xaTag) return;                    /* 全站注入 + 页面自带引用时去重 */

  var HEAD_BYTES = 524288;                       /* MP4 / FLAC 的探测窗口：前 512KB */
  var ID3_CAP    = 2 * 1024 * 1024;              /* ID3 tag 上限（含 padding），再大只取到这里 */
  var CACHE_MAX  = 300;

  var CACHE = {};                                /* url -> Promise<结果> */

  /* 取 [0, max-1]：支持 Range 就只取一段；不支持也只读到 max 字节就收手 */
  function fetchRange(url, max) {
    return fetch(url, { headers: { Range: 'bytes=0-' + (max - 1) } }).then(function (res) {
      if (res.status !== 206 && !res.ok) throw new Error('http ' + res.status);
      if (res.status === 206 || !res.body || !res.body.getReader) return res.arrayBuffer();
      var reader = res.body.getReader(), chunks = [], total = 0;
      return (function pump() {
        return reader.read().then(function (r) {
          if (!r.done) {
            chunks.push(r.value);
            total += r.value.length;
            if (total < max) return pump();
          }
          try { reader.cancel(); } catch (e) {}
          var out = new Uint8Array(total), off = 0, i;
          for (i = 0; i < chunks.length; i++) { out.set(chunks[i], off); off += chunks[i].length; }
          return out.buffer;
        });
      })();
    });
  }

  /* 16 字节探针：判容器格式；（ID3）顺手读出 tag 总长度 */
  function probeFormat(u8) {
    if (u8.length >= 10 && u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33) {
      var size = ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
      return { kind: 'id3', tagSize: size };
    }
    if (u8.length > 12 && ascii(u8, 4, 4) === 'ftyp') return { kind: 'mp4' };
    if (u8.length > 8 && ascii(u8, 0, 4) === 'fLaC') return { kind: 'flac' };
    return { kind: 'none' };                     /* 裸 MPEG / WAV / OGG / webm… */
  }

  /* ===================== 解析器（与它在 article-audio.js 里的原实现逐字一致） ===================== */
  function be32(u8, p) { return (u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]; }
  function be32u(u8, p) { return ((u8[p] << 24) | (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3]) >>> 0; }
  function le32(u8, p) { return (u8[p] | (u8[p + 1] << 8) | (u8[p + 2] << 16) | (u8[p + 3] << 24)) >>> 0; }
  function ascii(u8, p, n) {
    var s = '';
    for (var i = 0; i < n && p + i < u8.length; i++) s += String.fromCharCode(u8[p + i]);
    return s;
  }
  function utf8(u8) { try { return new TextDecoder('utf-8').decode(u8); } catch (e) { return ''; } }
  function decodeText(u8, enc) {
    if (!u8 || !u8.length) return '';
    try {
      if (enc === 1) return new TextDecoder('utf-16').decode(u8);
      if (enc === 2) return new TextDecoder('utf-16be').decode(u8);
      if (enc === 3) return new TextDecoder('utf-8').decode(u8);
      /* enc 0 名义上是 latin1，但中文场景里写入方多半写的是 UTF-8：先试 UTF-8，出现乱码再退 GBK */
      var t = new TextDecoder('utf-8').decode(u8);
      if (t.indexOf('\uFFFD') >= 0) { try { t = new TextDecoder('gbk').decode(u8); } catch (e) {} }
      return t;
    } catch (e) { return utf8(u8); }
  }
  function findAtom(u8, name, from) {
    var n = name.length;
    for (var i = from || 0; i + n <= u8.length; i++) {
      var ok = true;
      for (var k = 0; k < n; k++) { if (u8[i + k] !== name.charCodeAt(k)) { ok = false; break; } }
      if (ok) return i;
    }
    return -1;
  }

  /* ---- ID3v2（mp3）---- */
  function parseId3v2(u8) {
    var ver = u8[3], flags = u8[5];
    var size = ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
    var pos = 10;
    if (flags & 0x40) {                        /* extended header */
      var ext = (ver === 4)
        ? (((u8[10] & 0x7f) << 21) | ((u8[11] & 0x7f) << 14) | ((u8[12] & 0x7f) << 7) | (u8[13] & 0x7f))
        : be32u(u8, 10);
      pos = 10 + ext;
    }
    var end = Math.min(u8.length, 10 + size), out = {};
    while (pos + 10 <= end) {
      var id = ascii(u8, pos, 4);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      var fsize = (ver === 4)
        ? (((u8[pos + 4] & 0x7f) << 21) | ((u8[pos + 5] & 0x7f) << 14) | ((u8[pos + 6] & 0x7f) << 7) | (u8[pos + 7] & 0x7f))
        : be32u(u8, pos + 4);
      if (fsize <= 0 || pos + 10 + fsize > u8.length) break;
      id3Frame(id, u8.subarray(pos + 10, pos + 10 + fsize), out);
      pos += 10 + fsize;
    }
    return out;
  }

  function id3Frame(id, body, out) {
    if (!body.length) return;
    var enc = body[0], rest = body.subarray(1);

    if (id === 'TIT2' || id === 'TPE1' || id === 'TALB') {
      var v = decodeText(rest, enc).replace(/\0+$/, '').trim();
      if (!v) return;
      if (id === 'TIT2') out.title = out.title || v;
      else if (id === 'TPE1') out.artist = out.artist || v;
      else out.album = out.album || v;
      return;
    }

    if (id === 'APIC') {                       /* 内嵌封面 */
      if (out.cover) return;
      var i = 0, mime = '';
      while (i < rest.length && rest[i] !== 0) mime += String.fromCharCode(rest[i++]);
      i++;                                     /* mime 的结束 0 */
      i++;                                     /* picture type 1 字节 */
      if (enc === 1 || enc === 2) {            /* 描述串按 UTF-16 双字节 0 结束 */
        while (i + 1 < rest.length && !(rest[i] === 0 && rest[i + 1] === 0)) i++;
        i += 2;
      } else {
        while (i < rest.length && rest[i] !== 0) i++;
        i++;
      }
      var pic = rest.subarray(i);
      if (pic.length > 64) out.cover = { data: pic, mime: mime || 'image/jpeg' };
      return;
    }

    if (id === 'USLT') {                       /* 内嵌纯文本歌词（带轴的是 SYLT，交给 .lrc / LRCLIB） */
      if (out.plainLyrics) return;
      var t = decodeText(body.subarray(4), enc);   /* enc(1) + 语言(3) + 描述 + 0 + 正文 */
      var cut = t.indexOf('\0');
      var text = (cut >= 0 ? t.slice(cut + 1) : t).trim();
      if (text) out.plainLyrics = text;
      return;
    }
  }

  /* ---- MP4 / M4A ---- */
  function parseMp4(u8) {
    var out = {};
    /* moov 在前 512KB 内才行（流式优化的文件 moov 在尾部，那就交给后面的兜底） */
    var ilst = findAtom(u8, 'ilst', 0);
    if (ilst < 0) return out;
    var p = ilst + 4;
    while (p + 8 <= u8.length) {
      var size = be32u(u8, p);
      if (size < 8 || p + size > u8.length) break;
      var name = ascii(u8, p + 4, 4);
      var body = u8.subarray(p + 8, p + size);
      var di = findAtom(body, 'data', 0);
      if (di >= 4) {
        var dsize = be32u(body, di - 4);
        var dtype = be32u(body, di + 4);
        var val = body.subarray(di + 12, dsize > 0 ? Math.min(body.length, di - 4 + dsize) : body.length);
        if (name === '\u00a9nam' || name === '\u00a9ART' || name === '\u00a9alb') {
          var tv = utf8(val).replace(/\0+$/, '').trim();
          if (tv) {
            if (name === '\u00a9nam') out.title = out.title || tv;
            else if (name === '\u00a9ART') out.artist = out.artist || tv;
            else out.album = out.album || tv;
          }
        } else if (name === '\u00a9lyr') {
          if (!out.plainLyrics) out.plainLyrics = utf8(val).trim();
        } else if (name === 'covr') {
          if (!out.cover && val.length > 64) {
            out.cover = { data: val, mime: dtype === 14 ? 'image/png' : 'image/jpeg' };
          }
        }
      }
      p += size;
    }
    return out;
  }

  /* ---- FLAC ---- */
  function parseFlac(u8) {
    var out = {}, p = 4;
    while (p + 4 <= u8.length) {
      var hdr = u8[p], last = hdr & 0x80, type = hdr & 0x7f;
      var len = (u8[p + 1] << 16) | (u8[p + 2] << 8) | u8[p + 3];
      var body = u8.subarray(p + 4, Math.min(u8.length, p + 4 + len));

      if (type === 4) {                        /* VORBIS_COMMENT */
        var q = 4 + le32(body, 0);              /* 跳过 vendor 串 */
        var cnt = le32(body, q); q += 4;
        for (var i = 0; i < cnt && q + 4 <= body.length; i++) {
          var l = le32(body, q); q += 4;
          var kv = utf8(body.subarray(q, q + l)); q += l;
          var eq = kv.indexOf('=');
          if (eq < 0) continue;
          var k = kv.slice(0, eq).toUpperCase(), v = kv.slice(eq + 1).trim();
          if (!v) continue;
          if (k === 'TITLE') out.title = out.title || v;
          else if (k === 'ARTIST') out.artist = out.artist || v;
          else if (k === 'ALBUM') out.album = out.album || v;
          else if (k === 'LYRICS' || k === 'UNSYNCEDLYRICS') out.plainLyrics = out.plainLyrics || v;
        }
      } else if (type === 6) {                 /* PICTURE */
        var r = 4, ml = be32u(body, r); r += 4;
        var mime = utf8(body.subarray(r, r + ml)); r += ml;
        r += 4 + be32u(body, r);               /* 描述串 */
        r += 16;                               /* width / height / depth / colors */
        var dataLen = be32u(body, r); r += 4;
        var pic = body.subarray(r, r + dataLen);
        if (!out.cover && pic.length > 64) out.cover = { data: pic, mime: mime || 'image/jpeg' };
      }

      p += 4 + len;
      if (last) break;
    }
    return out;
  }

  function parseTags(buf) {
    var u8 = new Uint8Array(buf);
    try {
      if (u8.length > 10 && u8[0] === 0x49 && u8[1] === 0x44 && u8[2] === 0x33) return parseId3v2(u8);   /* ID3 */
      if (u8.length > 12 && ascii(u8, 4, 4) === 'ftyp') return parseMp4(u8);
      if (u8.length > 8 && ascii(u8, 0, 4) === 'fLaC') return parseFlac(u8);
    } catch (e) {}
    return {};                                 /* ogg / wav / webm 先不解析 */
  }

  function coverUrlOf(cover) {
    try { return URL.createObjectURL(new Blob([cover.data], { type: cover.mime || 'image/jpeg' })); }
    catch (e) { return ''; }
  }

  /* ===================== 对外接口 ===================== */

  function read(url) {
    if (!url) return Promise.resolve(empty());
    if (CACHE[url]) return CACHE[url];
    var p = fetchRange(url, 16).then(function (head) {
      var f = probeFormat(new Uint8Array(head));
      if (f.kind === 'id3') {
        var need = Math.min(10 + f.tagSize, ID3_CAP);
        if (need <= 16) return {};
        return fetchRange(url, need).then(parseTags);
      }
      if (f.kind === 'mp4' || f.kind === 'flac') return fetchRange(url, HEAD_BYTES).then(parseTags);
      return {};                                 /* 解析不出东西，别再白拉字节 */
    }).then(function (t) {
      return {
        title:   t.title || '',
        artist:  t.artist || '',
        album:   t.album || '',
        plainLyrics: t.plainLyrics || '',
        coverUrl: t.cover ? coverUrlOf(t.cover) : ''     /* 已经是可直接 <img src> 的 blob URL */
      };
    }).catch(function (e) {
      if (window.__xaTagDebug) console.warn('[audio-tag]', url, (e && e.message) || e);
      return empty();
    });
    if (Object.keys(CACHE).length > CACHE_MAX) CACHE = {};   /* 粗粒度上限，够用 */
    CACHE[url] = p;
    return p;                                    /* ★ 失败也缓存：别在同一首歌上反复重试 */
  }

  function empty() { return { title: '', artist: '', album: '', plainLyrics: '', coverUrl: '' }; }

  window.__xaTag = {
    read: read,
    HEAD_BYTES: HEAD_BYTES
  };
})();
