#include "settings.hpp"

#include <filesystem>
#include <fstream>

#include <glibmm/miscutils.h>
#include <spdlog/spdlog.h>

#include "platform.hpp"

#ifdef WITH_KEYCHAIN
#include <keychain/keychain.h>
#endif

const std::string KeychainPackage = "com.github.uowuo.abaddon";
const std::string KeychainService = "abaddon-client-token";
const std::string KeychainUser = "";

SettingsManager::SettingsManager(const std::string &filename)
    : m_filename(filename) {
    if (!std::filesystem::exists(filename)) {
        std::fstream fs;
        fs.open(filename, std::ios::out);
        fs.close();
    }

    try {
        m_ok = m_file.load_from_file(m_filename, Glib::KEY_FILE_KEEP_COMMENTS);
    } catch (const Glib::Error &e) {
        spdlog::get("ui")->error("Error opening settings KeyFile: {}", e.what().c_str());

        // GKeyFile takes the whole file or none of it. One line that is not a key
        // and value, a group or a comment makes load_from_file fail, and every
        // setting in the file - window size, chosen sheet, the lot - is silently
        // replaced by defaults for the rest of the session, behind a dialog that
        // says only "The settings file could not be opened!". Framed by adding
        // "this is not a key value pair" to a real ini: the window opened at the
        // default size with the default theme and no explanation of either.
        //
        // A line this parser cannot read is not a reason to throw away the lines
        // it can. The file is re-read, keeping groups, comments, blank lines and
        // anything shaped like key=value, and dropping the rest - remembered, so
        // the window can name what was skipped instead of shrugging.
        m_ok = RepairFile();
    }

    DefineSettings();
    if (m_ok) ReadSettings();
}

bool SettingsManager::RepairFile() {
    std::ifstream in(m_filename);
    if (!in) return false;

    std::string rebuilt;
    std::string line;
    int number = 0;
    while (std::getline(in, line)) {
        ++number;
        if (!line.empty() && line.back() == '\r') line.pop_back();

        const auto first = line.find_first_not_of(" \t");
        const bool blank = first == std::string::npos;
        const char lead = blank ? ' ' : line[first];
        const auto equals = line.find('=');
        const bool structural = blank || lead == '#' || lead == ';' || lead == '[';
        const bool assignment = equals != std::string::npos && (blank || first < equals);

        if (structural || assignment) {
            rebuilt += line;
            rebuilt += '\n';
        } else {
            m_ignored_lines.push_back("line " + std::to_string(number) + ": " + line);
        }
    }

    if (m_ignored_lines.empty()) return false;

    try {
        return m_file.load_from_data(rebuilt, Glib::KEY_FILE_KEEP_COMMENTS);
    } catch (const Glib::Error &e) {
        spdlog::get("ui")->error("Settings file could still not be read after dropping {} line(s): {}", m_ignored_lines.size(), e.what().c_str());
        return false;
    }
}

// semi-misleading name... only handles keychain (token is a normal setting)
// DONT call AddSetting here
void SettingsManager::HandleReadToken() {
#ifdef WITH_KEYCHAIN
    using namespace std::string_literals;

    if (!m_settings.UseKeychain) return;

    // Move to keychain if present in .ini
    std::string token = m_settings.DiscordToken;

    if (!token.empty()) {
        keychain::Error error {};
        keychain::setPassword(KeychainPackage, KeychainService, KeychainUser, token, error);
        if (error) {
            spdlog::get("ui")->error("Keychain error setting token: {}", error.message);
        } else {
            m_file.remove_key("discord", "token");
            // The token left the file, so the file on disk is stale. Close()
            // saves on this even when no setting changed.
            m_file_dirty = true;
        }
    }

    keychain::Error error {};
    m_settings.DiscordToken = keychain::getPassword(KeychainPackage, KeychainService, KeychainUser, error);
    if (error && error.type != keychain::ErrorType::NotFound) {
        spdlog::get("ui")->error("Keychain error reading token: {} ({})", error.message, error.code);
    }
#endif
}

void SettingsManager::HandleWriteToken() {
#ifdef WITH_KEYCHAIN
    if (m_settings.UseKeychain) {
        keychain::Error error {};

        keychain::setPassword(KeychainPackage, KeychainService, KeychainUser, m_settings.DiscordToken, error);
        if (error) {
            spdlog::get("ui")->error("Keychain error setting token: {}", error.message);
        }
    }
#endif
    // else it will get enumerated over as part of definitions
}

void SettingsManager::DefineSettings() {
    using namespace std::string_literals;

    AddSetting("discord", "api_base", "https://discord.com/api/v9"s, &Settings::APIBaseURL);
    AddSetting("discord", "gateway", "wss://gateway.discord.gg/?v=9&encoding=json&compress=zlib-stream"s, &Settings::GatewayURL);
    AddSetting("discord", "token", ""s, &Settings::DiscordToken);
    AddSetting("discord", "memory_db", false, &Settings::UseMemoryDB);
    AddSetting("discord", "prefetch", false, &Settings::Prefetch);
    AddSetting("discord", "autoconnect", false, &Settings::Autoconnect);
    AddSetting("discord", "keychain", true, &Settings::UseKeychain);
    AddSetting("discord", "cookie", ""s, &Settings::Cookie);
    AddSetting("discord", "build_number", 0, &Settings::BuildNumber);
    AddSetting("discord", "setup_warned", false, &Settings::SetupWarned);
    AddSetting("discord", "dump_ready", false, &Settings::DumpReady);

    AddSetting("gui", "css", "main.css"s, &Settings::MainCSS);
    AddSetting("gui", "animated_guild_hover_only", true, &Settings::AnimatedGuildHoverOnly);
    AddSetting("gui", "animations", true, &Settings::ShowAnimations);
    // Follow the system unless the file says otherwise, and unless the file is
    // old enough to only have "animations" - MigrateMotionPreference reads that.
    AddSetting("gui", "motion", static_cast<int>(MotionFollowSystem), &Settings::MotionMode);
    AddSetting("gui", "custom_emojis", true, &Settings::ShowCustomEmojis);
    AddSetting("gui", "owner_crown", true, &Settings::ShowOwnerCrown);
    AddSetting("gui", "save_state", true, &Settings::SaveState);
    AddSetting("gui", "stock_emojis", false, &Settings::ShowStockEmojis);
    AddSetting("gui", "unreads", true, &Settings::Unreads);
    AddSetting("gui", "hide_muted_channels", false, &Settings::HideMutedChannels);
    AddSetting("gui", "alt_menu", false, &Settings::AltMenu);
    AddSetting("gui", "hide_to_tray", false, &Settings::HideToTray);
    AddSetting("gui", "show_deleted_indicator", true, &Settings::ShowDeletedIndicator);
    AddSetting("gui", "font_scale", -1.0, &Settings::FontScale);
    AddSetting("gui", "folder_icon_only", false, &Settings::FolderIconOnly);
    AddSetting("gui", "classic_change_guild_on_open", true, &Settings::ClassicChangeGuildOnOpen);
    AddSetting("gui", "image_embed_clamp_width", 400, &Settings::ImageEmbedClampWidth);
    AddSetting("gui", "image_embed_clamp_height", 300, &Settings::ImageEmbedClampHeight);
    AddSetting("gui", "classic_channels", false, &Settings::ClassicChannels);
    AddSetting("gui", "show_channel_pane", true, &Settings::ShowChannelPane);
    AddSetting("gui", "show_member_pane", true, &Settings::ShowMemberPane);

    AddSetting("gui", "window_width", 1200, &Settings::WindowWidth);
    AddSetting("gui", "window_height", 800, &Settings::WindowHeight);
    AddSetting("gui", "window_maximized", false, &Settings::WindowMaximized);
    AddSetting("gui", "window_x", -1, &Settings::WindowX);
    AddSetting("gui", "window_y", -1, &Settings::WindowY);

    AddSetting("http", "concurrent", 20, &Settings::CacheHTTPConcurrency);
    AddSetting("http", "user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/67.0.3396.87 Safari/537.36"s, &Settings::UserAgent);

    AddSetting("style", "expandercolor", "rgba(255, 83, 112, 0)"s, &Settings::ChannelsExpanderColor);
    AddSetting("style", "nsfwchannelcolor", "#970d0d"s, &Settings::NSFWChannelColor);
    AddSetting("style", "mentionbadgecolor", "rgba(184, 37, 37, 0)"s, &Settings::MentionBadgeColor);
    AddSetting("style", "mentionbadgetextcolor", "rgba(251, 251, 251, 0)"s, &Settings::MentionBadgeTextColor);
    AddSetting("style", "unreadcolor", "rgba(255, 255, 255, 0)"s, &Settings::UnreadIndicatorColor);

#ifdef _WIN32
    AddSetting("notifications", "enabled", false, &Settings::NotificationsEnabled);
    AddSetting("notifications", "playsound", false, &Settings::NotificationsPlaySound);

    AddSetting("windows", "hideconsole", false, &Settings::HideConsole);
#else
    AddSetting("notifications", "enabled", true, &Settings::NotificationsEnabled);
    AddSetting("notifications", "playsound", true, &Settings::NotificationsPlaySound);
#endif

    // "none" is the default: a VAD drops whole frames, and a dropped frame is
    // missing speech, not quieter speech.
    AddSetting("voice", "vad", "none"s, &Settings::VAD);
    AddSetting("voice", "backends", ""s, &Settings::Backends);
    AddSetting("voice", "ghost_mode", false, &Settings::GhostMode);
    AddSetting("voice", "record", false, &Settings::RecordVoice);
    AddSetting("voice", "recordings_dir", ""s, &Settings::RecordingsDir);
    AddSetting("voice", "bitrate", 512000, &Settings::Bitrate);
    AddSetting("voice", "noise_suppression", false, &Settings::NoiseSuppression);
    AddSetting("voice", "mix_mono", false, &Settings::MixMono);
}

void SettingsManager::ReadSettings() {
    for (auto &[k, setting] : m_definitions) {
        switch (setting.Type) {
            case SettingDefinition::TypeString:
                try {
                    m_settings.*(setting.Ptr.String) = m_file.get_string(setting.Section, setting.Name);
                } catch (...) {}
                break;
            case SettingDefinition::TypeBool:
                try {
                    m_settings.*(setting.Ptr.Bool) = m_file.get_boolean(setting.Section, setting.Name);
                } catch (...) {}
                break;
            case SettingDefinition::TypeDouble:
                try {
                    m_settings.*(setting.Ptr.Double) = m_file.get_double(setting.Section, setting.Name);
                } catch (...) {}
                break;
            case SettingDefinition::TypeInt:
                try {
                    m_settings.*(setting.Ptr.Int) = m_file.get_integer(setting.Section, setting.Name);
                } catch (...) {}
                break;
        }
    }

    HandleReadToken();

    MigrateMotionPreference();

    m_read_settings = m_settings;
}

void SettingsManager::MigrateMotionPreference() {
    // has_key throws when the group itself is absent, and "absent" is the shape a
    // settings file has before anything has been saved: a first launch, or a file
    // whose only section is [discord]. Uncaught, that throw reached terminate()
    // and the client died on startup before drawing a window - and every fixture
    // in .redesign/check-settings.ps1 had a [gui] group, so the instrument was
    // green over a crash. The group is checked first for that reason.
    if (!m_file.has_group("gui")) return;

    // An explicit motion key wins over anything the old one said: the user has
    // answered this question directly, in this file, after the key appeared.
    if (m_file.has_key("gui", "motion")) return;

    // No motion key and no animations key: a fresh install, and the default is
    // to follow the system. Nothing is written - a launch is not an edit.
    if (!m_file.has_key("gui", "animations")) return;

    try {
        m_settings.MotionMode = m_file.get_boolean("gui", "animations")
            ? static_cast<int>(MotionOn)
            : static_cast<int>(MotionOff);
    } catch (...) {
        // A value that is neither true nor false is not a choice; leave the
        // default rather than guess which way the user meant.
    }
}

bool SettingsManager::ResolveMotion() const {
    switch (m_settings.MotionMode) {
        case MotionOn:
            return true;
        case MotionOff:
            return false;
        default:
            return Platform::SystemPrefersMotion();
    }
}

bool SettingsManager::IsValid() const {
    return m_ok;
}

const std::vector<std::string> &SettingsManager::GetIgnoredLines() const {
    return m_ignored_lines;
}

SettingsManager::Settings &SettingsManager::GetSettings() {
    return m_settings;
}

void SettingsManager::Close() {
    if (m_ok) {
        // Saved only when something changed. save_to_file rewrites the whole
        // file every time it is called, so an unconditional save at exit is a
        // launch that edits the file it just read - and a file rewritten on
        // every launch is a file a backup tool, a sync client and a diff all
        // see churn in for no reason. m_file_dirty covers the one case where
        // the KeyFile itself was altered during loading rather than by a
        // setting.
        bool changed = m_file_dirty;

        for (auto &[k, setting] : m_definitions) {
            switch (setting.Type) {
                case SettingDefinition::TypeString:
                    if (m_settings.*(setting.Ptr.String) != m_read_settings.*(setting.Ptr.String)) {
                        m_file.set_string(setting.Section, setting.Name, m_settings.*(setting.Ptr.String));
                        changed = true;
                    }
                    break;
                case SettingDefinition::TypeBool:
                    if (m_settings.*(setting.Ptr.Bool) != m_read_settings.*(setting.Ptr.Bool)) {
                        m_file.set_boolean(setting.Section, setting.Name, m_settings.*(setting.Ptr.Bool));
                        changed = true;
                    }
                    break;
                case SettingDefinition::TypeDouble:
                    if (m_settings.*(setting.Ptr.Double) != m_read_settings.*(setting.Ptr.Double)) {
                        m_file.set_double(setting.Section, setting.Name, m_settings.*(setting.Ptr.Double));
                        changed = true;
                    }
                    break;
                case SettingDefinition::TypeInt:
                    if (m_settings.*(setting.Ptr.Int) != m_read_settings.*(setting.Ptr.Int)) {
                        m_file.set_integer(setting.Section, setting.Name, m_settings.*(setting.Ptr.Int));
                        changed = true;
                    }
                    break;
            }
        }

        if (!changed) return;

        HandleWriteToken();

        try {
            if (!m_file.save_to_file(m_filename)) {
                spdlog::get("ui")->error("Failed to save settings KeyFile");
            } else {
                // What is on disk is now what is in memory. Without this the
                // next Close() compares against the values loaded at startup,
                // so a setting that is toggled and then toggled back is never
                // written and the file keeps whichever value it had in the
                // middle - a window maximized and restored would stay maximized
                // on the next launch.
                m_read_settings = m_settings;
            }
        } catch (const Glib::Error &e) {
            spdlog::get("ui")->error("Failed to save settings Keyfile: {}", e.what().c_str());
        }
    }
}