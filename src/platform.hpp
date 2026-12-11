#pragma once
#include <string>

namespace Gtk {
class Window;
}

namespace Platform {
bool SetupFonts();
std::string FindResourceFolder();
std::string FindConfigFile();
std::string FindStateCacheFolder();

// The window's own rectangle in desktop pixels, frame included: the rectangle a
// pointer and the window manager work in, and the one an OS-level move writes.
// False before the window is realised or when the platform has no answer.
bool GetWindowRectangle(Gtk::Window &window, int &x, int &y, int &width, int &height);

// Puts the window's top-left corner at (x, y) without touching its size, its
// stacking order or the focus. False when there is no realised window yet.
bool SetWindowPosition(Gtk::Window &window, int x, int y);

// Whether this process is the only copy of the client running. The claim lives as
// long as the process does: a crash, a kill or a clean exit all release it, so the
// next launch is never refused because the last one died badly.
//
// The name is the claim's identity, not its location. The client and the stylebook
// hold different names because they are different surfaces: the stylebook opens
// without a Discord connection, writes nothing and reads nothing the client holds
// open, and taking the client's claim used to mean closing the client to look at
// the theme.
bool ClaimSingleInstance(const wchar_t *name = L"Local\\abaddon-single-instance");

// Best effort: bring the copy that already holds the claim to the front. False
// when it could not be found or the platform has no such notion.
bool ActivateExistingInstance();

// Whether the desktop itself is animating: the "show animations in Windows"
// checkbox, which is the answer a Follow-system motion setting defers to. True
// where the platform has no such preference, because inventing "off" for a user
// who never asked for it is worse than the motion they already tolerate.
bool SystemPrefersMotion();
} // namespace Platform
