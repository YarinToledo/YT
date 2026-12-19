// A saved iOS web clip can open its original page instead of the manifest start URL.
if (navigator.standalone || window.matchMedia('(display-mode: standalone)').matches) {
  window.location.replace('/')
}
