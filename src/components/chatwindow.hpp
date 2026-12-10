#pragma once
#include <string>
#include <set>
#include <gtkmm/button.h>
#include <gtkmm/eventbox.h>
#include <gtkmm/stack.h>
#include "discord/discord.hpp"
#include "discord/chatsubmitparams.hpp"
#include "completer.hpp"
#include "state.hpp"
#include "progressbar.hpp"

#ifdef WITH_LIBHANDY
class ChannelTabSwitcherHandy;
#endif

class ChatMessageHeader;
class ChatMessageItemContainer;
class ChatInput;
class ChatInputIndicator;
class RateLimitIndicator;
class ChatList;
class ChatWindow {
public:
    ChatWindow();

    Gtk::Widget *GetRoot() const;
    Snowflake GetActiveChannel() const;

    void Clear();
    // The empty column says the same thing whether the client is signed out,
    // still connecting, or connected with nothing open - three different
    // situations with three different next steps, so it is told which one it is.
    void UpdatePlaceholder(bool discord_started, bool discord_ready, bool has_token, bool token_rejected);
    void SetMessages(const std::vector<Message> &msgs); // clear contents and replace with given set
    void SetActiveChannel(Snowflake id);
    void AddNewMessage(const Message &data);              // append new message to bottom
    void DeleteMessage(Snowflake id);                     // add [deleted] indicator
    void UpdateMessage(Snowflake id);                     // add [edited] indicator
    void AddNewHistory(const std::vector<Message> &msgs); // prepend messages
    void InsertChatInput(const std::string &text);
    Snowflake GetOldestListedMessage(); // oldest message that is currently in the ListBox
    void UpdateReactions(Snowflake id);
    void SetTopic(const std::string &text);
    void AddAttachment(const Glib::RefPtr<Gio::File> &file);

    void StartEditing(Snowflake message_id);
    void StopEditing();

#ifdef WITH_LIBHANDY
    void OpenNewTab(Snowflake id);
    TabsState GetTabsState();
    void UseTabsState(const TabsState &state);
    void GoBack();
    void GoForward();
    [[nodiscard]] bool CanGoBack() const;
    [[nodiscard]] bool CanGoForward() const;
    void GoToPreviousTab();
    void GoToNextTab();
    void GoToTab(int idx);
#endif

protected:
    bool m_is_replying = false;
    Snowflake m_replying_to;

    void StartReplying(Snowflake message_id);
    void StopReplying();

    bool m_is_editing = false;
    Snowflake m_editing_id;

    Snowflake m_active_channel;

    bool OnInputSubmit(ChatSubmitParams data);

    bool ProcessKeyEvent(GdkEventKey *e);
    bool OnKeyPressEvent(GdkEventKey *e);
    void OnScrollEdgeOvershot(Gtk::PositionType pos);

    void OnMessageSendFail(const std::string &nonce, float retry_after);

    Gtk::Box *m_main;
    // Gtk::ListBox *m_list;
    // Gtk::ScrolledWindow *m_scroll;

    // The column above is only shown once a channel is open; before that the
    // stack shows m_placeholder instead. See the note in the constructor.
    Gtk::Stack *m_root;
    Gtk::Box *m_placeholder;
    Gtk::Label *m_placeholder_title;
    Gtk::Label *m_placeholder_hint;
    Gtk::Button *m_placeholder_action;
    // Which signal the one button emits. Its label changes with the state, so the
    // action has to change with it: "Set Token" that connects with the token that
    // was just rejected is the same dead end with a different word on it.
    bool m_placeholder_action_wants_token = false;

    Gtk::EventBox m_topic; // todo probably make everything else go on the stack
    Gtk::Label m_topic_text;

    ChatList *m_chat;

    ChatInput *m_input;

    Completer m_completer;
    ChatInputIndicator *m_input_indicator;
    RateLimitIndicator *m_rate_limit_indicator;
    Gtk::Box *m_meta;
    MessageUploadProgressBar m_progress;

#ifdef WITH_LIBHANDY
    ChannelTabSwitcherHandy *m_tab_switcher;
#endif

public:
    using type_signal_action_message_edit = sigc::signal<void, Snowflake, Snowflake>;
    using type_signal_action_chat_submit = sigc::signal<void, ChatSubmitParams>;
    using type_signal_action_chat_load_history = sigc::signal<void, Snowflake>;
    using type_signal_action_channel_click = sigc::signal<void, Snowflake, bool>;
    using type_signal_action_insert_mention = sigc::signal<void, Snowflake>;
    using type_signal_action_reaction_add = sigc::signal<void, Snowflake, Glib::ustring>;
    using type_signal_action_reaction_remove = sigc::signal<void, Snowflake, Glib::ustring>;
    using type_signal_action_connect = sigc::signal<void>;
using type_signal_action_set_token = sigc::signal<void>;

    type_signal_action_message_edit signal_action_message_edit();
    type_signal_action_chat_submit signal_action_chat_submit();
    type_signal_action_chat_load_history signal_action_chat_load_history();
    type_signal_action_channel_click signal_action_channel_click();
    type_signal_action_insert_mention signal_action_insert_mention();
    type_signal_action_reaction_add signal_action_reaction_add();
    type_signal_action_reaction_remove signal_action_reaction_remove();
    type_signal_action_connect signal_action_connect();
type_signal_action_set_token signal_action_set_token();

private:
    type_signal_action_message_edit m_signal_action_message_edit;
    type_signal_action_chat_submit m_signal_action_chat_submit;
    type_signal_action_chat_load_history m_signal_action_chat_load_history;
    type_signal_action_channel_click m_signal_action_channel_click;
    type_signal_action_insert_mention m_signal_action_insert_mention;
    type_signal_action_reaction_add m_signal_action_reaction_add;
    type_signal_action_reaction_remove m_signal_action_reaction_remove;
    type_signal_action_connect m_signal_action_connect;
    type_signal_action_set_token m_signal_action_set_token;
};
