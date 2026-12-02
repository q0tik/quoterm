import Cocoa
import WebKit
class H: NSObject, WKScriptMessageHandler {
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print("page:", m.body); fflush(stdout) }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 200), styleMask: [.borderless], backing: .buffered, defer: false)
win.alphaValue = 0.02; win.ignoresMouseEvents = true; win.level = .floating
let cfg = WKWebViewConfiguration(); let h = H()
cfg.userContentController.add(h, name: "q")
let wv = WKWebView(frame: NSRect(x: 0, y: 0, width: 300, height: 200), configuration: cfg)
win.contentView!.addSubview(wv)
win.orderFrontRegardless()
wv.loadHTMLString("""
<script>
let n=0; (function f(){n++; requestAnimationFrame(f)})();
let t=0; setInterval(()=>t++, 83);
document.addEventListener('visibilitychange',()=>webkit.messageHandlers.q.postMessage('vis '+document.visibilityState));
setInterval(()=>{webkit.messageHandlers.q.postMessage(`dpr=${devicePixelRatio} iw=${innerWidth} vis=${document.visibilityState} raf/s=${n} timer/s=${t}`); n=0; t=0}, 1000);
</script>
""", baseURL: nil)
DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { print("== pageZoom 1.2"); wv.pageZoom = 1.2 }
DispatchQueue.main.asyncAfter(deadline: .now() + 5) { print("== hidden"); wv.isHidden = true }
DispatchQueue.main.asyncAfter(deadline: .now() + 9) { print("== shown"); wv.isHidden = false }
DispatchQueue.main.asyncAfter(deadline: .now() + 11.5) { print("== window orderOut"); win.orderOut(nil) }
DispatchQueue.main.asyncAfter(deadline: .now() + 15) { exit(0) }
app.run()
