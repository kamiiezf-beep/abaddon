#pragma once
#ifdef WITH_VOICE

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

// Writes the call to a 48 kHz stereo 16-bit PCM WAV file.
//
// Two rules shaped this class:
//
//   1. Push() runs inside the miniaudio playback callback. It must never
//      allocate, never lock, never block and never touch the disk. It converts
//      into a preallocated ring and returns.
//   2. The disk lives on its own thread. A slow or stalled disk fills the ring
//      and then drops frames, which is audible as a gap in the file, but the
//      voice stream keeps running because nothing in the callback waits.
//
// The format is the one Opus decodes into, so nothing is resampled on the way
// out. Several people talking at once routinely sums past unity; the mix is
// clamped, not wrapped.
class VoiceRecorder {
public:
    static constexpr int SampleRate = 48000;
    static constexpr int Channels = 2;
    static constexpr int Bits = 16;
    static constexpr int HeaderBytes = 44;

    VoiceRecorder() = default;
    ~VoiceRecorder();

    VoiceRecorder(const VoiceRecorder &) = delete;
    VoiceRecorder &operator=(const VoiceRecorder &) = delete;

    // Creates `directory` if needed, picks a file name that does not exist yet,
    // writes a zero-length header and starts the writer thread. Returns false
    // and leaves the recorder idle when the file cannot be opened; callers
    // treat that as "recording is off", never as something to retry.
    bool Start(const std::filesystem::path &directory, const std::string &label);

    // Drains the ring, patches the header sizes, closes the file, joins the
    // writer. Safe to call when not recording.
    void Stop();

    // Audio-callback entry point. Interleaved stereo float frames.
    void Push(const float *frames, size_t frame_count) noexcept;

    [[nodiscard]] bool IsRecording() const noexcept;
    [[nodiscard]] uint64_t GetDroppedFrames() const noexcept;
    [[nodiscard]] std::string GetPath() const;

private:
    // 2^18 frames is 5.46 s of slack at 48 kHz. A writer thread that keeps up
    // needs a few milliseconds of it; the rest absorbs a scheduling hiccup.
    static constexpr size_t RingFrames = 1 << 18;
    static constexpr size_t RingMask = RingFrames - 1;
    static constexpr size_t IoChunkFrames = 4096;
    static constexpr uint64_t MaxDataBytes = 0xFFFFFFFFull - HeaderBytes;

    void WriteLoop();
    void PatchHeader();

    std::vector<int16_t> m_ring;
    std::atomic<uint64_t> m_head { 0 };    // frames produced by Push
    std::atomic<uint64_t> m_tail { 0 };    // frames consumed by WriteLoop
    std::atomic<uint64_t> m_dropped { 0 }; // frames lost to a full ring
    std::atomic<bool> m_active { false };
    std::atomic<bool> m_stop { false };

    std::thread m_writer;
    std::mutex m_wake_mutex;
    std::condition_variable m_wake;

    std::ofstream m_file;
    std::string m_path;
    uint64_t m_data_bytes = 0;
    std::atomic<bool> m_full { false };
};

#endif
