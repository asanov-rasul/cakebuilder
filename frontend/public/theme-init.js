/* Apply the saved/system theme before first paint (storefront only).
   A separate file, not an inline script: the CSP allows only 'self' scripts. */
(function () {
  try {
    if (location.pathname.indexOf("/shop/") !== 0) return;
    var t = localStorage.getItem("cb-theme");
    if (t !== "light" && t !== "dark") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
})();
