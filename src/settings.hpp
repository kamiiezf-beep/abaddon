#pragma once
#include <string>
#include <type_traits>
#include <vector>
#include <glibmm/keyfile.h>

class SettingsManager {
public:
    struct Settings {
        // [discord]
        std::string APIBaseURL;
        std::string GatewayURL;
        std::string DiscordToken;
        bool UseMemoryDB;
        bool Prefetch;
        bool Autoconnect;
        bool UseKeychain;
        // Scraped from discord.com/app once and reused, so a normal launch
        // does no network work and shows nothing before the window is usable.
        std::string Cookie;
        int BuildNumber;
        bool SetupWarned;
        // A developer diagnostic, never a user-facing switch: writes the gateway's
        // READY payload to the per-user folder on every connect. Off by default.
        bool DumpReady;

        // [gui]
        std::string MainCSS;
        bool AnimatedGuildHoverOnly;
        // Animated content: GIF avatars, emoji and guild icons. Unrelated to the
        // interface's own transitions, which MotionMode governs.
        bool ShowAnimations;
        // The interface's motion: hover and press, selection, fades. Follow/On/Off,
        // because the honest middle state is the one the operating system already
        // knows the answer to, and a client that ignores the system setting is the
        // client a motion-sensitive user uninstalls.
        int MotionMode;
        bool ShowCustomEmojis;
        bool ShowOwnerCrown;
        bool SaveState;
        bool ShowStockEmojis;
        bool Unreads;
        // A muted channel is drawn dimmed, because muting is a statement about
        // attention and not about existence. A reader who has finished deciding
        // that can say so here and have the row leave the list instead.
        bool HideMutedChannels;
        bool AltMenu;
        bool HideToTray;
        bool ShowDeletedIndicator;
        double FontScale;
        bool FolderIconOnly;
        bool ClassicChangeGuildOnOpen;
        int ImageEmbedClampWidth;
        int ImageEmbedClampHeight;
        bool ClassicChannels;
        // View > Channels and View > Members. Both panes start visible and both
        // toggles used to forget: Ctrl+L hid the channel list, the client was closed,
        // and the next launch put it back. Restored on the next launch like the rest
        // of [gui].
        bool ShowChannelPane;
        bool ShowMemberPane;
        // Restored on the next launch. A maximized window keeps the last
        // restored size in the first two, so unmaximizing returns to it.
        int WindowWidth;
        int WindowHeight;
        bool WindowMaximized;
        // The last free (not maximized) position, in desktop pixels. -1 means the
        // window has never been placed by hand and the window manager may choose.
        // A saved spot with no monitor under it is ignored on restore rather than
        // opened off the edge of a screen that is no longer attached.
        int WindowX;
        int WindowY;

        // [http]
        int CacheHTTPConcurrency;
        std::string UserAgent;

        // [style]
        std::string ChannelsExpanderColor;
        std::string NSFWChannelColor;
        std::string MentionBadgeColor;
        std::string MentionBadgeTextColor;
        std::string UnreadIndicatorColor;

        // [notifications]
        bool NotificationsEnabled;
        bool NotificationsPlaySound;

        // [voice]
        std::string VAD;
        std::string Backends;
        bool GhostMode;
        bool RecordVoice;
        std::string RecordingsDir;
        // Opus target, bits per second. 512000 is the ceiling for 48 kHz stereo
        // in 20 ms frames; anything above that the encoder clamps by itself.
        int Bitrate;
        // RNNoise's denoiser, independent of the VAD method. Off means the
        // capture is encoded exactly as the device produced it.
        bool NoiseSuppression;
        // Fold left and right into one signal before encoding. Off keeps the two
        // channels separate, which is what stereo means.
        bool MixMono;

        // [windows]
        bool HideConsole;
    };

    SettingsManager(const std::string &filename);

    // The three states of the motion switch. The numbers are what lands in
    // [gui] motion, so they are stable: 0 was the default before the key
    // existed and has to keep meaning what a fresh install gets.
    enum Motion : int {
        MotionFollowSystem = 0,
        MotionOn = 1,
        MotionOff = 2,
    };

    void Close();
    [[nodiscard]] bool IsValid() const;
    // Lines of the settings file that were dropped because the parser could not
    // read them, formatted as "line N: <text>". Empty when the file was clean.
    [[nodiscard]] const std::vector<std::string> &GetIgnoredLines() const;
    Settings &GetSettings();
    // Whether the interface should animate right now: MotionMode resolved
    // against the operating system for FollowSystem, and the stored answer for
    // the other two. Cheap enough to call on every focus.
    [[nodiscard]] bool ResolveMotion() const;

private:
    // Set when loading altered the KeyFile itself - the token moving to the
    // keychain - so Close() knows there is something to persist even though no
    // user setting differs from what was read.
    bool m_file_dirty = false;

    void HandleReadToken();
    void HandleWriteToken();
    // Re-reads the file keeping only the lines a KeyFile can parse. Returns true
    // when something usable came back; fills m_ignored_lines with what was left.
    bool RepairFile();

    void DefineSettings();
    void ReadSettings();
    // [gui] animations was the only motion switch before [gui] motion existed.
    // A false there was a user asking for less movement, so it carries into the
    // new key's answer instead of being reset to a default nobody chose. Never
    // writes: the file is not touched by loading it.
    void MigrateMotionPreference();

    // a little weird because i dont want to have to change every line where settings are used
    // why this way: i dont want to have to define a setting in multiple places and the old way was ugly
    struct SettingDefinition {
        using StringPtr = std::string Settings::*;
        using BoolPtr = bool Settings::*;
        using DoublePtr = double Settings::*;
        using IntPtr = int Settings::*;

        std::string Section;
        std::string Name;

        enum SettingType {
            TypeString,
            TypeBool,
            TypeDouble,
            TypeInt,
        } Type;

        union {
            StringPtr String;
            BoolPtr Bool;
            DoublePtr Double;
            IntPtr Int;
        } Ptr;
    };

    std::unordered_map<std::string, SettingDefinition> m_definitions;

    template<typename FieldType>
    void AddSetting(const char *section, const char *name, FieldType default_value, FieldType Settings::*ptr) {
        m_settings.*ptr = default_value;
        SettingDefinition definition;
        definition.Section = section;
        definition.Name = name;
        if constexpr (std::is_same<FieldType, std::string>::value) {
            definition.Type = SettingDefinition::TypeString;
            definition.Ptr.String = ptr;
        } else if constexpr (std::is_same<FieldType, bool>::value) {
            definition.Type = SettingDefinition::TypeBool;
            definition.Ptr.Bool = ptr;
        } else if constexpr (std::is_same<FieldType, double>::value) {
            definition.Type = SettingDefinition::TypeDouble;
            definition.Ptr.Double = ptr;
        } else if constexpr (std::is_same<FieldType, int>::value) {
            definition.Type = SettingDefinition::TypeInt;
            definition.Ptr.Int = ptr;
        }
        m_definitions[name] = definition;
    }

    bool m_ok;
    std::string m_filename;
    Glib::KeyFile m_file;
    Settings m_settings;
    Settings m_read_settings;
    std::vector<std::string> m_ignored_lines;
};
