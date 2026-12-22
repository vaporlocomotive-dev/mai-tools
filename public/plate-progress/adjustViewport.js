(function (w, d, n) {
  const BASEW = 700;
  const CW = 550;
  function updateMetaViewport() {
    const viewport = d.querySelector("meta[name='viewport']");
    if (!viewport) return;
    const ua = n.userAgent.toLowerCase();
    const iOS = ua.includes('iphone') || ua.includes('ipod') || ua.includes('ipad');
    const screenObj = w.screen || (typeof screen !== 'undefined' ? screen : null);
    const screenW = screenObj && Number(screenObj.width) > 0 ? Number(screenObj.width) : 0;
    const screenH = screenObj && Number(screenObj.height) > 0 ? Number(screenObj.height) : 0;
    const orientation = typeof w.orientation === 'number' ? Math.abs(w.orientation) : 0;
    const isLandscape =
      orientation === 90 ||
      (w.matchMedia
        ? w.matchMedia('(orientation: landscape)').matches
        : w.innerWidth > w.innerHeight);
    const physicalWidth = screenW
      ? isLandscape
        ? Math.max(screenW, screenH)
        : Math.min(screenW, screenH)
      : 0;
    const rawW = iOS
      ? physicalWidth ||
        (w.visualViewport && w.visualViewport.width) ||
        d.documentElement.clientWidth
      : w.outerWidth;
    const width = rawW > 0 ? rawW : d.documentElement.clientWidth;
    if (!width || width <= 0) return;
    const vpc =
      width < BASEW
        ? 'width=' + CW + ',initial-scale=' + width / CW
        : 'width=device-width,initial-scale=1.0';
    viewport.setAttribute('content', vpc + ',user-scalable=yes,shrink-to-fit=no');
  }
  updateMetaViewport();
  w.addEventListener('resize', updateMetaViewport);
  w.addEventListener('orientationchange', updateMetaViewport);
})(window, document, navigator);
