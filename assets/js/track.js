(function(){
  function ping(){
    var slug=location.pathname+(location.hash||'');
    fetch('/api/track?slug='+encodeURIComponent(slug)).catch(function(){});
  }
  ping();
  if(window.addEventListener) window.addEventListener('hashchange',ping);
})();
