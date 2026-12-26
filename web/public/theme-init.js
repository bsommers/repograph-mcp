(function () {
  var allowed = { mordor: 1, illuminated: 1, dark: 1, light: 1 };
  try {
    var saved = localStorage.getItem("repograph-theme");
    var theme = saved && allowed[saved] ? saved : "mordor";
    document.documentElement.setAttribute("data-theme", theme);
  } catch (_) {
    document.documentElement.setAttribute("data-theme", "mordor");
  }
})();
