(function () {
  try {
    var saved = localStorage.getItem('streamtray_theme') || 'light';
    document.documentElement.dataset.theme = saved;
    if (saved === 'dark') {
      document.documentElement.style.backgroundColor = '#050506';
      document.documentElement.style.colorScheme = 'dark';
      document.addEventListener('DOMContentLoaded', function () {
        document.querySelectorAll('img[src="/logo.svg"]').forEach(function (img) {
          img.setAttribute('src', '/logo-dark.svg');
        });
      });
    } else {
      document.documentElement.style.colorScheme = 'light';
    }
  } catch (e) {}
})();
