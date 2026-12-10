#pragma once
#ifdef WITH_VOICE
// clang-format off

#include <array>
#include <atomic>
#include <deque>
#include <gtkmm/treemodel.h>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <vector>
#include <miniaudio.h>
#include <opus.h>
#include <sigc++/sigc++.h>
#include <spdlog/spdlog.h>

#ifdef WITH_RNNOISE
#include <rnnoise.h>
#endif

#include "devices.hpp"
#include "recorder.hpp"
// clang-format on

class AudioManager {
public:
    AudioManager(const Glib::ustring &backends_string);
    ~AudioManager();

    void AddSSRC(uint32_t ssrc);
    void RemoveSSRC(uint32_t ssrc);
    void RemoveAllSSRCs();

    void SetOpusBuffer(uint8_t *ptr);
    void FeedMeOpus(uint32_t ssrc, const std::vector<uint8_t> &data);

    void StartCaptureDevice();
    void StopCaptureDevice();

    void SetPlaybackDevice(const Gtk::TreeModel::iterator &iter);
    void SetCaptureDevice(const Gtk::TreeModel::iterator &iter);

    void SetCapture(bool capture);
    void SetPlayback(bool playback);

    void SetCaptureGate(double gate);
    void SetCaptureGain(double gain);
    double GetCaptureGate() const noexcept;
    double GetCaptureGain() const noexcept;

    void SetMuteSSRC(uint32_t ssrc, bool mute);
    void SetVolumeSSRC(uint32_t ssrc, double volume);
    double GetVolumeSSRC(uint32_t ssrc) const;

    void SetEncodingApplication(int application);
    int GetEncodingApplication();
    void SetSignalHint(int signal);
    int GetSignalHint();
    void SetBitrate(int bitrate);
    int GetBitrate();

    void Enumerate();

    bool OK() const;

    double GetCaptureVolumeLevel() const noexcept;
    double GetSSRCVolumeLevel(uint32_t ssrc) const noexcept;

    AudioDevices &GetDevices();

    uint32_t GetRTPTimestamp() const noexcept;

    enum class VADMethod {
        // Frames go to the encoder untouched. This is the default: a gate drops
        // whole 20 ms frames, so quiet speech disappears instead of being quiet.
        None,
        Gate,
        RNNoise,
    };

    void SetVADMethod(const std::string &method);
    void SetVADMethod(VADMethod method);
    VADMethod GetVADMethod() const;

    static std::vector<ma_backend> ParseBackendsList(const Glib::ustring &list);

#ifdef WITH_RNNOISE
    float GetCurrentVADProbability() const;
    double GetRNNProbThreshold() const;
    void SetRNNProbThreshold(double value);
    void SetSuppressNoise(bool value);
    bool GetSuppressNoise() const;
#endif

    void SetMixMono(bool value);
    bool GetMixMono() const;

    // Feeds a known stereo signal down the real encoder for ten seconds: half a
    // second of tone in the left ear, then half a second in the right, then
    // again. It proves the transmit chain carries two channels and that the
    // other end decodes them - without needing a stereo microphone to exist.
    void SetTestTone(bool on);
    bool GetTestTone() const;

    // Call recording. The tap sits on the mixed playback stream, so the file
    // holds exactly what the client played: every unmuted participant, summed,
    // no monitoring echo. Starting and stopping is driven by the voice
    // connection, not by the audio device.
    VoiceRecorder &GetRecorder();

private:
    void OnCapturedPCM(const int16_t *pcm, ma_uint32 frames);

    // Re-applies the options that are not arguments to opus_encoder_create.
    // Caller holds m_enc_mutex.
    void ApplyEncoderOptions();

    void UpdateReceiveVolume(uint32_t ssrc, const int16_t *pcm, int frames);
    void UpdateCaptureVolume(const int16_t *pcm, ma_uint32 frames);
    std::atomic<int> m_capture_peak_meter = 0;

    bool DecayVolumeMeters();

    bool CheckVADVoiceGate();

#ifdef WITH_RNNOISE
    bool CheckVADRNNoise(const int16_t *pcm, float *denoised_left, float *denoised_right);

    void RNNoiseInitialize();
    void RNNoiseUninitialize();
#endif

    friend void data_callback(ma_device *, void *, const void *, ma_uint32);
    friend void capture_data_callback(ma_device *, void *, const void *, ma_uint32);

    std::thread m_thread;

    bool m_ok;

    // playback
    ma_device m_playback_device;
    ma_device_config m_playback_config;
    ma_device_id m_playback_id;
    // capture
    ma_device m_capture_device;
    ma_device_config m_capture_config;
    ma_device_id m_capture_id;

    ma_context m_context;

    mutable std::mutex m_mutex;
    mutable std::mutex m_enc_mutex;

#ifdef WITH_RNNOISE
    mutable std::mutex m_rnn_mutex;
#endif

    std::unordered_map<uint32_t, std::pair<std::deque<int16_t>, OpusDecoder *>> m_sources;

    OpusEncoder *m_encoder;

    uint8_t *m_opus_buffer = nullptr;

    std::atomic<bool> m_should_capture = true;
    std::atomic<bool> m_should_playback = true;

    std::atomic<double> m_capture_gate = 0.0;
    std::atomic<double> m_capture_gain = 1.0;
    std::atomic<double> m_prob_threshold = 0.5;
    std::atomic<float> m_vad_prob = 0.0;
    std::atomic<bool> m_enable_noise_suppression = false;
    std::atomic<bool> m_mix_mono = false;

    std::atomic<bool> m_test_tone = false;
    std::atomic<uint64_t> m_test_tone_frames = 0;
    double m_test_tone_phase = 0.0;

    // The encoder's bitrate, kept here so a re-create (coding mode change) puts
    // back what was asked for instead of reading it back out of a fresh encoder.
    // 512 kbps is what a 48 kHz stereo stream in 10 ms frames can use, and it is
    // what the first packet must already be at - a 64 kbps first frame is a
    // narrowband first impression on the far end.
    std::atomic<int> m_bitrate = 512000;

    // What the far end can actually check: the TOC byte of every Opus packet
    // carries a stereo flag. Set means two channels, clear means mono, and the
    // only way to see it from inside a running client is to read the header of
    // what was just encoded.
    std::atomic<uint64_t> m_packets_sent = 0;
    std::atomic<uint64_t> m_packets_stereo = 0;

    // Capture-side stereo reality check. A microphone array that Windows
    // duplicates into two identical channels is indistinguishable from stereo
    // downstream, so the difference between the two channels is measured and
    // logged instead of assumed.
    std::atomic<uint64_t> m_capture_frames = 0;
    double m_lr_difference_accum = 0.0;
    double m_lr_total_accum = 0.0;

    std::unordered_set<uint32_t> m_muted_ssrcs;
    std::unordered_map<uint32_t, double> m_volume_ssrc;

    mutable std::mutex m_vol_mtx;
    std::unordered_map<uint32_t, double> m_volumes;

    AudioDevices m_devices;

    VoiceRecorder m_recorder;

    VADMethod m_vad_method = VADMethod::None;
#ifdef WITH_RNNOISE
    DenoiseState *m_rnnoise[2];
#endif
    std::atomic<uint32_t> m_rtp_timestamp = 0;

    ma_log m_ma_log;
    std::shared_ptr<spdlog::logger> m_log;

public:
    using type_signal_opus_packet = sigc::signal<void(int payload_size)>;
    type_signal_opus_packet signal_opus_packet();

private:
    type_signal_opus_packet m_signal_opus_packet;
};
#endif
