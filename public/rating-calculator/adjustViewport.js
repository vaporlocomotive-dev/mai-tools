(function (w, d, n) {
  const BASEW = 700;
  const CW = 550;
  function updateMetaViewport() {
    const viewport = d.querySelector("meta[name='viewport']");
    if (!viewport) return;
    const ua = n.userAgent.toLowerCase();
    const iOS = ua.includes('iphone') || ua.includes('ipod') || ua.includes('ipad');
    const rawW = iOS ? d.documentElement.clientWidth : w.outerWidth;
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
