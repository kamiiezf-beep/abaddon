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
} // namespace Platform
