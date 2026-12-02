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
//
// Pointer input for checks, as the window ignores the real pointer: with
// QUIET_WINDOW_INPUT=<file>, lines appended to that file are played into the
// app's largest window, each as AppKit would deliver it: `move x y`,
// `down x y`, `drag x y`, `up x y` (window px, from the top left), and
// `key escape` (Esc pressed and let go). The file is emptied once read.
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
static NSWindow *q_target(void){
  NSWindow *best=nil;
  for (NSWindow *w in [NSApp windows]) if (!best || w.frame.size.width*w.frame.size.height > best.frame.size.width*best.frame.size.height) best=w;
  return best;
}
static void q_play(NSString *path){
  NSString *text=[NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
  if (text.length==0) return;
  [@"" writeToFile:path atomically:NO encoding:NSUTF8StringEncoding error:nil];
  NSWindow *w=q_target(); if (!w) return;
  CGFloat h=w.contentView.frame.size.height;
  for (NSString *line in [text componentsSeparatedByString:@"\n"]) {
    NSArray *p=[line componentsSeparatedByString:@" "];
    if (p.count==2 && [p[0] isEqualToString:@"key"] && [p[1] isEqualToString:@"escape"]) {
      for (NSNumber *t in @[@(NSEventTypeKeyDown), @(NSEventTypeKeyUp)])
        [w sendEvent:[NSEvent keyEventWithType:(NSEventType)t.integerValue location:NSZeroPoint modifierFlags:0 timestamp:[[NSProcessInfo processInfo] systemUptime] windowNumber:w.windowNumber context:nil characters:@"\x1b" charactersIgnoringModifiers:@"\x1b" isARepeat:NO keyCode:53]];
      continue;
    }
    if (p.count<3) continue;
    NSDictionary *types=@{@"move":@(NSEventTypeMouseMoved), @"down":@(NSEventTypeLeftMouseDown), @"drag":@(NSEventTypeLeftMouseDragged), @"up":@(NSEventTypeLeftMouseUp)};
    NSNumber *t=types[p[0]]; if (!t) continue;
    NSPoint at=NSMakePoint([p[1] doubleValue], h-[p[2] doubleValue]);
    NSEvent *e=[NSEvent mouseEventWithType:(NSEventType)t.integerValue location:at modifierFlags:0 timestamp:[[NSProcessInfo processInfo] systemUptime] windowNumber:w.windowNumber context:nil eventNumber:0 clickCount:1 pressure:(t.integerValue==NSEventTypeMouseMoved?0:1)];
    [w sendEvent:e];
  }
}
__attribute__((constructor)) static void init(void){
  const char *input=getenv("QUIET_WINDOW_INPUT");
  if (input) {
    NSString *path=[NSString stringWithUTF8String:input];
    dispatch_async(dispatch_get_main_queue(), ^{
      [NSTimer scheduledTimerWithTimeInterval:0.05 repeats:YES block:^(NSTimer *_){ q_play(path); }];
    });
  }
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
