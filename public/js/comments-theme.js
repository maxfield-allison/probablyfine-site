// Comentario draws its own palette from the theme attribute. Match it to the
// site's colour scheme, set before first paint by Arcology Time, so Light and
// Whimsical by day get light comments and the dark themes get dark ones. Runs
// after the element is parsed and before the deferred Comentario script reads
// the attribute; /js/theme-site.js follows later changes.
(function () {
  var light = document.documentElement.style.colorScheme === 'light';
  var els = document.querySelectorAll('comentario-comments');
  for (var i = 0; i < els.length; i++) els[i].setAttribute('theme', light ? 'light' : 'dark');
})();
