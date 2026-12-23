#import <AppKit/AppKit.h>
#import <objc/runtime.h>
#include <pthread.h>
#include <stdatomic.h>
#include <unistd.h>
static _Atomic int delayMs = 0, onMain = 0, offMain = 0;
static void Ask(void) { if (pthread_main_np()) atomic_fetch_add(&onMain, 1); else atomic_fetch_add(&offMain, 1); int ms = atomic_load(&delayMs); if (ms) usleep(ms * 1000); }
#define HOOK(type, sel) do { Method m = class_getInstanceMethod([NSScreen class], @selector(sel)); \
  type (*orig)(id, SEL) = (type(*)(id, SEL))method_getImplementation(m); \
  method_setImplementation(m, imp_implementationWithBlock(^type(id s) { Ask(); return orig(s, @selector(sel)); })); } while (0)
static void *Poll(void *path) {
  char counts[1024]; snprintf(counts, sizeof counts, "%s.n", (char *)path);
  for (;; usleep(10000)) { FILE *f = fopen(path, "r"); int ms = 0; if (f) { if (fscanf(f, "%d", &ms) != 1) ms = 0; fclose(f); } atomic_store(&delayMs, ms);
    FILE *n = fopen(counts, "w"); if (n) { fprintf(n, "%d %d\n", atomic_load(&onMain), atomic_load(&offMain)); fclose(n); } }
}
__attribute__((constructor)) static void Init(void) {
  char *path = getenv("LATE_FILE");
  if (!path || [NSProcessInfo.processInfo.arguments.firstObject containsString:@"Helper"]) return;
  HOOK(NSRect, visibleFrame); HOOK(NSTimeInterval, minimumRefreshInterval); HOOK(NSInteger, maximumFramesPerSecond); HOOK(NSString *, localizedName);
  pthread_t t; pthread_create(&t, NULL, Poll, strdup(path));
}
