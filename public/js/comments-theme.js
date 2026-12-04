// Comentario draws its own palette from the theme attribute. Match it to the
// site theme chosen before first paint (theme.js), so Light gets light
// comments and the dark themes get dark ones. Runs after the element is
// parsed and before the deferred Comentario script reads the attribute.
(function () {
  var theme = document.documentElement.getAttribute('data-theme');
  var light = theme === 'light';
  var els = document.querySelectorAll('comentario-comments');
  for (var i = 0; i < els.length; i++) els[i].setAttribute('theme', light ? 'light' : 'dark');
})();
