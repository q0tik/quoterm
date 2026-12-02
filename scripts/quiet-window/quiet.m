// Test-only (macOS): keeps an app's windows off the person's screen and out of
// their focus, while the app still draws them, so `herdr-app shot` works.
// Loaded with DYLD_INSERT_LIBRARIES by run.sh beside this file; never shipped.
//
// It swaps a few AppKit methods at load: the app never activates or asks for
// attention, runs as an accessory (no Dock icon, no menu bar), and every window
// is ordered back, fully transparent, ignores the pointer and is put at
// (-20000, -20000), whatever the app asks. AppKit keeps a corner of it on a
// display (which nothing draws, alpha 0); don't override constrainFrameRect to
// push it off entirely: with no screen, GPUI crashes reading the screen's frame.
// Behind other windows macOS reports it occluded, which stops GPUI's display link
// and tells mods the window is hidden (`window().visible`), so animations would
// stand still in shots: it reports itself visible instead.
#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>
static void swap(Class c, SEL a, SEL b){ Method m1=class_getInstanceMethod(c,a), m2=class_getInstanceMethod(c,b); if(m1&&m2) method_exchangeImplementations(m1,m2); }
@implementation NSApplication (Quiet)
- (void)q_activateIgnoringOtherApps:(BOOL)f { }
- (void)q_activate { }
- (BOOL)q_setActivationPolicy:(NSApplicationActivationPolicy)p { return [self q_setActivationPolicy:NSApplicationActivationPolicyAccessory]; }
- (void)q_requestUserAttention:(NSInteger)t { }
@end
@implementation NSWindow (Quiet)
- (void)q_hide { [self setAlphaValue:0]; [self setIgnoresMouseEvents:YES]; [self setFrameOrigin:NSMakePoint(-20000,-20000)]; }
- (void)q_makeKeyAndOrderFront:(id)s { [self q_hide]; [self orderBack:nil]; [self q_hide]; }
- (void)q_orderFront:(id)s { [self q_hide]; [self orderBack:nil]; [self q_hide]; }
- (void)q_orderFrontRegardless { [self q_hide]; [self orderBack:nil]; [self q_hide]; }
- (void)q_makeKeyWindow { }
- (void)q_setFrameOrigin:(NSPoint)p { [self q_setFrameOrigin:NSMakePoint(-20000,-20000)]; }
- (void)q_setFrame:(NSRect)r display:(BOOL)d { r.origin=NSMakePoint(-20000,-20000); [self q_setFrame:r display:d]; }
- (void)q_toggleFullScreen:(id)s { }
- (NSWindowOcclusionState)q_occlusionState { return [self q_occlusionState] | NSWindowOcclusionStateVisible; }
@end
__attribute__((constructor)) static void init(void){
  Class A=[NSApplication class], W=[NSWindow class];
  swap(A,@selector(activateIgnoringOtherApps:),@selector(q_activateIgnoringOtherApps:));
  swap(A,@selector(activate),@selector(q_activate));
  swap(A,@selector(setActivationPolicy:),@selector(q_setActivationPolicy:));
  swap(A,@selector(requestUserAttention:),@selector(q_requestUserAttention:));
  swap(W,@selector(makeKeyAndOrderFront:),@selector(q_makeKeyAndOrderFront:));
  swap(W,@selector(orderFront:),@selector(q_orderFront:));
  swap(W,@selector(orderFrontRegardless),@selector(q_orderFrontRegardless));
  swap(W,@selector(makeKeyWindow),@selector(q_makeKeyWindow));
  swap(W,@selector(setFrameOrigin:),@selector(q_setFrameOrigin:));
  swap(W,@selector(setFrame:display:),@selector(q_setFrame:display:));
  swap(W,@selector(toggleFullScreen:),@selector(q_toggleFullScreen:));
  swap(W,@selector(occlusionState),@selector(q_occlusionState));
}
