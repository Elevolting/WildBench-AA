/** M18 vector popup only. Ctrl+P and browser-menu printing do not consult a DOM
 * button. While unverified, print an instruction, never the provisional SVG(s).
 * The ready page inherits its original @page sizes/fonts with no overlay. */
export function guardNativePrint(popup:Window):()=>void {
  const doc=popup.document,style=doc.createElement("style");
  style.media="print";
  style.textContent=`
    html,body {height:auto!important;min-height:0!important;width:auto!important;margin:0!important;background:white!important;}
    html body > * {display:none!important;}
    html body::before {content:"矢量图尚未就绪。请取消此次打印，待打印页显示「打印 / 另存 PDF」后重新打印。";display:block!important;margin:12mm;color:black!important;font:14pt/1.5 system-ui,sans-serif;}
  `;
  doc.head.append(style);
  let ready=false,early=false,cleared=false;
  const media=popup.matchMedia("print");
  function release(){
    if(!ready||early||media.matches||cleared)return;
    cleared=true;style.remove();
    popup.removeEventListener("beforeprint",before);popup.removeEventListener("afterprint",after);
    media.removeEventListener("change",change);
  }
  function before(){if(!cleared)early=true;}
  function after(){early=false;release();}
  function change(e:MediaQueryListEvent){if(!e.matches){early=false;release();}}
  popup.addEventListener("beforeprint",before);popup.addEventListener("afterprint",after);
  media.addEventListener("change",change);
  return ()=>{ready=true;release();};
}
