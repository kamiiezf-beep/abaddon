// Compiles the real src/audio/recorder.cpp and exercises it, so the WAV it
// writes can be parsed by something that is not me.
//
// Every printf below is a machine-readable line the verifier checks. Nothing
// here knows about GTK, miniaudio or Discord - only the recorder.

#include "recorder.hpp"

#include <cmath>
#include <cstdio>
#include <fstream>
#include <string>
#include <vector>

static const float kPi = 3.14159265358979323846f;

static void FillTone(std::vector<float> &buf, int first_frame, int frames, float hz, float gain) {
    for (int i = 0; i < frames; i++) {
        const float t = static_cast<float>(first_frame + i) / 48000.0f;
        const float s = gain * std::sin(2.0f * kPi * hz * t);
        buf[static_cast<size_t>(i) * 2 + 0] = s;
        buf[static_cast<size_t>(i) * 2 + 1] = s * 0.5f;
    }
}

int main(int argc, char **argv) {
    if (argc < 2) {
        std::printf("usage: harness <outdir>\n");
        return 2;
    }
    const std::string dir = argv[1];

    // --- 1: a known signal, an exact frame count, and a clipped block -------
    {
        VoiceRecorder r;
        if (!r.Start(dir, "voice-1234567890")) {
            std::printf("T1 START_FAILED\n");
            return 1;
        }

        // 0.1 s: 1 kHz on the left, 500 Hz at half gain on the right
        const int frames = 4800;
        std::vector<float> buf(static_cast<size_t>(frames) * 2);
        FillTone(buf, 0, frames, 1000.0f, 0.5f);
        for (int i = 0; i < frames; i++) {
            const float t = static_cast<float>(i) / 48000.0f;
            buf[static_cast<size_t>(i) * 2 + 1] = 0.25f * std::sin(2.0f * kPi * 500.0f * t);
        }
        r.Push(buf.data(), frames);

        // 16 frames at 2.5: must clamp to full scale, not wrap to noise
        std::vector<float> hot(32, 2.5f);
        r.Push(hot.data(), 16);

        std::printf("T1 PATH %s\n", r.GetPath().c_str());
        std::printf("T1 RECORDING %s\n", r.IsRecording() ? "true" : "false");
        r.Stop();
        std::printf("T1 DROPPED %llu\n", static_cast<unsigned long long>(r.GetDroppedFrames()));
        std::printf("T1 RECORDING_AFTER_STOP %s\n", r.IsRecording() ? "true" : "false");
        r.Stop();
        std::printf("T1 DOUBLE_STOP ok\n");
    }

    // --- 2: the destructor has to stop too, or exit leaves a broken file ----
    {
        std::string path;
        {
            VoiceRecorder r;
            if (!r.Start(dir, "destructor")) {
                std::printf("T2 START_FAILED\n");
                return 1;
            }
            std::vector<float> buf(960 * 2);
            FillTone(buf, 0, 960, 440.0f, 0.4f);
            r.Push(buf.data(), 960);
            path = r.GetPath();
        }
        std::printf("T2 PATH %s\n", path.c_str());
    }

    // --- 3: two calls in the same second must not truncate each other ------
    {
        VoiceRecorder a;
        VoiceRecorder b;
        if (!a.Start(dir, "collide") || !b.Start(dir, "collide")) {
            std::printf("T3 START_FAILED\n");
            return 1;
        }
        std::printf("T3 A %s\n", a.GetPath().c_str());
        std::printf("T3 B %s\n", b.GetPath().c_str());
        std::printf("T3 DISTINCT %s\n", a.GetPath() != b.GetPath() ? "yes" : "no");
        a.Stop();
        b.Stop();
    }

    // --- 4: a label is a label, never a path -------------------------------
    {
        VoiceRecorder r;
        if (!r.Start(dir, "../../etc/passwd\r\nx")) {
            std::printf("T4 START_FAILED\n");
            return 1;
        }
        std::printf("T4 PATH %s\n", r.GetPath().c_str());
        r.Stop();
    }

    // --- 5: a folder that cannot be created leaves recording off -----------
    {
        const std::string blocker = dir + "/not-a-directory";
        {
            std::ofstream f(blocker.c_str());
            f << "x";
        }
        VoiceRecorder r;
        const bool ok = r.Start(blocker + "/sub", "nope");
        std::printf("T5 START %s\n", ok ? "true" : "false");
        std::printf("T5 RECORDING %s\n", r.IsRecording() ? "true" : "false");
        r.Stop();
    }

    // --- 6: the real cadence - 480 frames per callback, 100 callbacks ------
    // One second of audio pushed the way the device actually pushes it. The
    // file must come out exactly 48000 frames long, which only happens if the
    // ring is drained completely before the header is patched.
    {
        VoiceRecorder r;
        if (!r.Start(dir, "cadence")) {
            std::printf("T6 START_FAILED\n");
            return 1;
        }
        std::vector<float> buf(480 * 2);
        for (int k = 0; k < 100; k++) {
            FillTone(buf, k * 480, 480, 440.0f, 0.3f);
            r.Push(buf.data(), 480);
        }
        std::printf("T6 PATH %s\n", r.GetPath().c_str());
        r.Stop();
        std::printf("T6 DROPPED %llu\n", static_cast<unsigned long long>(r.GetDroppedFrames()));
    }

    // --- 7: overflow the ring on purpose --------------------------------
    // 30 seconds of audio pushed as fast as the CPU can convert it, which is
    // far faster than any disk. The ring holds 5.46 s. Frames must be dropped
    // and counted, the file must stay valid, and the voice stream must not
    // care - that is the whole contract.
    {
        VoiceRecorder r;
        if (!r.Start(dir, "overflow")) {
            std::printf("T7 START_FAILED\n");
            return 1;
        }
        std::vector<float> buf(480 * 2);
        for (int k = 0; k < 3000; k++) { // 3000 * 480 = 30 s
            FillTone(buf, k * 480, 480, 300.0f, 0.2f);
            r.Push(buf.data(), 480);
        }
        std::printf("T7 PATH %s\n", r.GetPath().c_str());
        std::printf("T7 DROPPED %llu\n", static_cast<unsigned long long>(r.GetDroppedFrames()));
        r.Stop();
    }

    // --- 8: start and stop with no audio at all -------------------------
    {
        VoiceRecorder r;
        if (!r.Start(dir, "empty")) {
            std::printf("T8 START_FAILED\n");
            return 1;
        }
        std::printf("T8 PATH %s\n", r.GetPath().c_str());
        r.Stop();
        std::printf("T8 DROPPED %llu\n", static_cast<unsigned long long>(r.GetDroppedFrames()));
    }

    // --- 9: the same object records twice ---------------------------------
    // Stop() leaves the ring allocated so a second call reuses it. That is only
    // safe if Start() resets every counter; if it did not, the second file
    // would inherit the first one's length.
    {
        VoiceRecorder r;
        if (!r.Start(dir, "reuse-a")) {
            std::printf("T9 START_FAILED\n");
            return 1;
        }
        std::vector<float> buf(2400 * 2);
        FillTone(buf, 0, 2400, 660.0f, 0.5f);
        r.Push(buf.data(), 2400);
        const std::string first = r.GetPath();
        r.Stop();

        // A push after Stop must go nowhere and must not touch freed memory.
        r.Push(buf.data(), 2400);
        std::printf("T9 PUSH_AFTER_STOP %s\n", r.GetDroppedFrames() == 0 ? "ignored" : "counted");

        if (!r.Start(dir, "reuse-b")) {
            std::printf("T9 RESTART_FAILED\n");
            return 1;
        }
        std::printf("T9 FIRST %s\n", first.c_str());
        std::printf("T9 SECOND %s\n", r.GetPath().c_str());
        std::printf("T9 DISTINCT %s\n", first != r.GetPath() ? "yes" : "no");
        std::vector<float> half(1200 * 2);
        FillTone(half, 0, 1200, 330.0f, 0.5f);
        r.Push(half.data(), 1200);
        r.Stop();
        std::printf("T9 SECOND_DROPPED %llu\n", static_cast<unsigned long long>(r.GetDroppedFrames()));
    }

    std::printf("DONE ok\n");
    return 0;
}
