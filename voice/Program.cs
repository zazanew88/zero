using System.Collections.Concurrent;
using System.Globalization;
using System.Net.Http.Json;
using System.Speech.Synthesis;
using System.Text;
using System.Text.RegularExpressions;
using NAudio.Wave;
using Whisper.net;
using Whisper.net.Ggml;

internal static class Program
{
    private const int SampleRate = 16_000;
    private const int MinimumSpeechBytes = SampleRate * 2 / 2;
    private const int SilenceBuffersToEnd = 9;
    private const int MaximumSpeechBuffers = 120;
    private static readonly string[] WakePhrases = ["zero online", "zero on line", "siro online"];
    private static readonly Regex WakePhrasePattern = new(
        @"\b(?:zero[\W_]+online|zero[\W_]+on[\W_]+line|siro[\W_]+online)\b",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private sealed record Options(string DataDirectory, string CoreUrl, string DesktopExecutable);

    private static async Task<int> Main(string[] args)
    {
        if (args.Contains("--self-test", StringComparer.Ordinal))
            return await RunSelfTestAsync(args);

        Options? options = null;
        HttpClient? http = null;
        try
        {
            options = ParseOptions(args);
            if (options is null) return 2;
            using var mutex = new Mutex(true, @"Local\ZERO-Voice-Wake", out var ownsMutex);
            if (!ownsMutex) return 0;

            var enabledPath = Path.Combine(options.DataDirectory, "voice_wake_enabled");
            if (!File.Exists(enabledPath)) return 0;
            var voiceDirectory = Path.Combine(options.DataDirectory, "voice");
            Directory.CreateDirectory(voiceDirectory);
            var modelPath = Path.Combine(voiceDirectory, "ggml-small.bin");
            http = CreateCoreClient(options);

            await ReportStatus(http, "Memuat model suara lokal.");
            await EnsureModelAsync(modelPath, http);
            using var factory = WhisperFactory.FromPath(modelPath);
            using var processor = factory.CreateBuilder().WithLanguage("auto").Build();
            using var synthesizer = new SpeechSynthesizer();
            var hasIndonesianVoice = SelectIndonesianVoice(synthesizer);

            await ReportStatus(http, hasIndonesianVoice
                ? "Mikrofon aktif; ucapkan ZERO ONLINE untuk memanggil ZERO."
                : "Mikrofon aktif; suara TTS Indonesia belum terpasang, memakai suara Windows bawaan.");
            await ListenAsync(options, http, processor, synthesizer, enabledPath);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error);
            if (http is not null)
                await ReportStatus(http, $"Voice listener gagal: {error.Message}");
            return 1;
        }
        finally
        {
            http?.Dispose();
        }
    }

    private static Options? ParseOptions(string[] args)
    {
        string? dataDirectory = null;
        string? coreUrl = null;
        string? desktopExecutable = null;
        for (var index = 0; index < args.Length; index++)
        {
            if (index + 1 >= args.Length) continue;
            switch (args[index])
            {
                case "--data-dir": dataDirectory = args[++index]; break;
                case "--core-url": coreUrl = args[++index]; break;
                case "--desktop-exe": desktopExecutable = args[++index]; break;
            }
        }

        if (string.IsNullOrWhiteSpace(dataDirectory) ||
            string.IsNullOrWhiteSpace(coreUrl) ||
            string.IsNullOrWhiteSpace(desktopExecutable))
        {
            Console.Error.WriteLine("Required: --data-dir, --core-url, and --desktop-exe.");
            return null;
        }

        return new Options(
            Path.GetFullPath(dataDirectory),
            coreUrl.TrimEnd('/'),
            Path.GetFullPath(desktopExecutable));
    }

    private static HttpClient CreateCoreClient(Options options)
    {
        var tokenPath = Path.Combine(options.DataDirectory, "core_api_token");
        if (!File.Exists(tokenPath)) throw new FileNotFoundException("ZERO Core API token is missing.", tokenPath);
        var token = File.ReadAllText(tokenPath).Trim();
        if (token.Length != 64 || !token.All(Uri.IsHexDigit))
            throw new InvalidDataException("ZERO Core API token has an invalid format.");

        var client = new HttpClient { BaseAddress = new Uri(options.CoreUrl), Timeout = TimeSpan.FromMinutes(3) };
        client.DefaultRequestHeaders.Add("X-Zero-Core-Token", token);
        return client;
    }

    private static async Task EnsureModelAsync(string modelPath, HttpClient http)
    {
        if (File.Exists(modelPath) && new FileInfo(modelPath).Length > 400_000_000) return;

        Directory.CreateDirectory(Path.GetDirectoryName(modelPath)!);
        var temporaryPath = $"{modelPath}.download";
        try
        {
            using var modelStream = await WhisperGgmlDownloader.Default.GetGgmlModelAsync(GgmlType.Small);
            await using (var file = new FileStream(temporaryPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                await modelStream.CopyToAsync(file);
                await file.FlushAsync();
            }

            if (new FileInfo(temporaryPath).Length < 400_000_000)
                throw new InvalidDataException("Downloaded Whisper model is incomplete.");
            File.Move(temporaryPath, modelPath, true);
        }
        catch (Exception error)
        {
            if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            await ReportStatus(http, $"Unduhan model suara gagal: {error.Message}");
            throw;
        }
    }

    private static async Task ListenAsync(
        Options options,
        HttpClient http,
        WhisperProcessor processor,
        SpeechSynthesizer synthesizer,
        string enabledPath)
    {
        using var audio = new BlockingCollection<byte[]>(boundedCapacity: 300);
        using var capture = new WaveInEvent
        {
            DeviceNumber = 0,
            WaveFormat = new WaveFormat(SampleRate, 16, 1),
            BufferMilliseconds = 100,
            NumberOfBuffers = 3
        };
        capture.DataAvailable += (_, eventArgs) =>
        {
            var packet = new byte[eventArgs.BytesRecorded];
            Buffer.BlockCopy(eventArgs.Buffer, 0, packet, 0, packet.Length);
            if (!audio.TryAdd(packet)) Console.Error.WriteLine("Voice input queue full; dropping microphone packet.");
        };
        capture.RecordingStopped += (_, eventArgs) =>
        {
            if (eventArgs.Exception is not null) Console.Error.WriteLine(eventArgs.Exception);
        };

        capture.StartRecording();
        var conversationId = Guid.NewGuid().ToString("N");
        var warmupPackets = new Queue<byte[]>();

        while (File.Exists(enabledPath))
        {
            var segment = CaptureSpeechSegment(audio, warmupPackets);
            if (segment.Length < MinimumSpeechBytes) continue;

            var transcript = await TranscribeAsync(processor, segment);
            if (string.IsNullOrWhiteSpace(transcript)) continue;
            Console.WriteLine($"Recognized: {transcript}");

            var wakeMatch = WakePhrasePattern.Match(transcript);
            if (wakeMatch.Success)
            {
                await PostWake(http);
                StartDesktop(options.DesktopExecutable);
                var trailing = transcript[(wakeMatch.Index + wakeMatch.Length)..]
                    .Trim(' ', '\t', ',', '.', '?', '!', ':', ';');
                if (trailing.Length < 3) continue;
                transcript = trailing;
            }
            else if (!await IsVoiceModeActive(http))
            {
                continue;
            }

            var command = transcript.Trim();
            if (IsStopCommand(command))
            {
                await DeactivateVoiceMode(http);
                await ReportStatus(http, "Mode suara dijeda; ucapkan ZERO ONLINE untuk memanggil kembali.");
                continue;
            }

            try
            {
                await ReportStatus(http, "Memproses ucapan.");
                var reply = await SendVoiceMessage(http, conversationId, command);
                if (!string.IsNullOrWhiteSpace(reply))
                {
                    capture.StopRecording();
                    while (audio.TryTake(out _)) { }
                    try
                    {
                        synthesizer.Speak(reply);
                    }
                    finally
                    {
                        if (File.Exists(enabledPath)) capture.StartRecording();
                    }
                }
            }
            catch (Exception error)
            {
                await ReportStatus(http, $"Percakapan suara gagal: {error.Message}");
            }
        }

        capture.StopRecording();
    }

    private static byte[] CaptureSpeechSegment(
        BlockingCollection<byte[]> audio,
        Queue<byte[]> warmupPackets)
    {
        var speech = new List<byte[]>();
        var started = false;
        var silence = 0;
        while (true)
        {
            if (!audio.TryTake(out var packet, TimeSpan.FromSeconds(2))) return [];
            var hasSpeech = GetRms(packet) >= 450;

            if (!started)
            {
                warmupPackets.Enqueue(packet);
                while (warmupPackets.Count > 3) warmupPackets.Dequeue();
                if (!hasSpeech) continue;
                started = true;
                speech.AddRange(warmupPackets);
                continue;
            }

            speech.Add(packet);
            if (hasSpeech) silence = 0;
            else if (++silence >= SilenceBuffersToEnd) break;
            if (speech.Count >= MaximumSpeechBuffers) break;
        }

        var length = speech.Sum(packet => packet.Length);
        var result = new byte[length];
        var offset = 0;
        foreach (var packet in speech)
        {
            Buffer.BlockCopy(packet, 0, result, offset, packet.Length);
            offset += packet.Length;
        }
        return result;
    }

    private static double GetRms(byte[] pcm)
    {
        if (pcm.Length < 2) return 0;
        double sumSquares = 0;
        var samples = pcm.Length / 2;
        for (var index = 0; index < samples; index++)
        {
            var sample = BitConverter.ToInt16(pcm, index * 2);
            sumSquares += sample * sample;
        }
        return Math.Sqrt(sumSquares / samples);
    }

    private static async Task<string> TranscribeAsync(WhisperProcessor processor, byte[] pcm)
    {
        using var wav = new MemoryStream(pcm.Length + 44);
        WriteWavHeader(wav, pcm.Length);
        await wav.WriteAsync(pcm);
        wav.Position = 0;
        var text = new StringBuilder();
        await foreach (var segment in processor.ProcessAsync(wav))
            text.Append(segment.Text);
        return text.ToString().Trim();
    }

    private static void WriteWavHeader(Stream stream, int dataLength)
    {
        using var writer = new BinaryWriter(stream, Encoding.ASCII, leaveOpen: true);
        writer.Write(Encoding.ASCII.GetBytes("RIFF"));
        writer.Write(36 + dataLength);
        writer.Write(Encoding.ASCII.GetBytes("WAVEfmt "));
        writer.Write(16);
        writer.Write((short)1);
        writer.Write((short)1);
        writer.Write(SampleRate);
        writer.Write(SampleRate * 2);
        writer.Write((short)2);
        writer.Write((short)16);
        writer.Write(Encoding.ASCII.GetBytes("data"));
        writer.Write(dataLength);
    }

    private static string Normalize(string text)
    {
        var chars = text
            .ToLowerInvariant()
            .Normalize(NormalizationForm.FormD)
            .Where(character => CharUnicodeInfo.GetUnicodeCategory(character) != UnicodeCategory.NonSpacingMark)
            .ToArray();
        return string.Join(' ', new string(chars).Split(
            [' ', '\t', '\r', '\n', ',', '.', '?', '!', ':', ';'],
            StringSplitOptions.RemoveEmptyEntries));
    }

    private static int FindWakePhrase(string transcript, out int phraseLength)
    {
        foreach (var phrase in WakePhrases)
        {
            var index = transcript.IndexOf(phrase, StringComparison.Ordinal);
            if (index < 0) continue;
            phraseLength = phrase.Length;
            return index;
        }
        phraseLength = 0;
        return -1;
    }

    private static bool IsStopCommand(string text)
    {
        var normalized = Normalize(text);
        if (normalized.StartsWith("zero ", StringComparison.Ordinal))
            normalized = normalized["zero ".Length..];
        return normalized is "stop" or "stop listening" or "berhenti" or "berhenti dulu" or
            "jeda" or "jeda dulu" or "jeda suara" or "matikan suara" or
            "matikan mode suara" or "diam dulu" or "cukup zero";
    }

    private static async Task<string> SendVoiceMessage(HttpClient http, string conversationId, string message)
    {
        using var response = await http.PostAsJsonAsync("/api/system/voice/chat", new { conversationId, message });
        var payload = await response.Content.ReadFromJsonAsync<VoiceReply>();
        if (!response.IsSuccessStatusCode)
            throw new InvalidOperationException(payload?.Error ?? $"ZERO Core responded with HTTP {(int)response.StatusCode}.");
        return payload?.Text ?? string.Empty;
    }

    private static async Task<bool> IsVoiceModeActive(HttpClient http)
    {
        try
        {
            var status = await http.GetFromJsonAsync<VoiceStatus>("/api/system/voice/status");
            return status?.ListeningActive == true;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine($"Could not read ZERO voice mode state: {error.Message}");
            return false;
        }
    }

    private static async Task PostWake(HttpClient http)
    {
        using var response = await http.PostAsync("/api/system/voice/wake", content: null);
        response.EnsureSuccessStatusCode();
    }

    private static async Task DeactivateVoiceMode(HttpClient http)
    {
        using var response = await http.PostAsync("/api/system/voice/deactivate", content: null);
        response.EnsureSuccessStatusCode();
    }

    private static async Task ReportStatus(HttpClient http, string message)
    {
        try
        {
            using var response = await http.PostAsJsonAsync("/api/system/voice/status", new { message });
            response.EnsureSuccessStatusCode();
        }
        catch (Exception error)
        {
            Console.Error.WriteLine($"Could not report voice listener status: {error.Message}");
        }
    }

    private static bool SelectIndonesianVoice(SpeechSynthesizer synthesizer)
    {
        var voice = synthesizer.GetInstalledVoices()
            .FirstOrDefault(candidate => candidate.Enabled &&
                candidate.VoiceInfo.Culture.Name.StartsWith("id", StringComparison.OrdinalIgnoreCase));
        if (voice is not null) synthesizer.SelectVoice(voice.VoiceInfo.Name);
        return voice is not null;
    }

    private static void StartDesktop(string executable)
    {
        if (!File.Exists(executable)) throw new FileNotFoundException("ZERO Desktop executable not found.", executable);
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
        {
            FileName = executable,
            Arguments = "--show",
            UseShellExecute = false,
            CreateNoWindow = true
        });
    }

    private sealed class VoiceReply
    {
        public string? Text { get; set; }
        public string? Error { get; set; }
    }

    private sealed class VoiceStatus
    {
        public bool ListeningActive { get; set; }
    }

    private static async Task<int> RunSelfTestAsync(string[] args)
    {
        var wake = FindWakePhrase(Normalize("Zero online, buka pengaturan"), out var length);
        if (wake != 0 || length != "zero online".Length)
            throw new InvalidOperationException("Wake phrase detection self-test failed.");
        var wakeWithPunctuation = WakePhrasePattern.Match("Zero, online, buka pengaturan");
        if (!wakeWithPunctuation.Success ||
            "Zero, online, buka pengaturan"[..(wakeWithPunctuation.Index + wakeWithPunctuation.Length)].TrimEnd(',', ' ') != "Zero, online")
            throw new InvalidOperationException("Punctuated wake phrase self-test failed.");
        if (!IsStopCommand("berhenti") || !IsStopCommand("ZERO, berhenti dulu"))
            throw new InvalidOperationException("Voice stop-command self-test failed.");
        using var wav = new MemoryStream();
        WriteWavHeader(wav, 0);
        if (!Encoding.ASCII.GetString(wav.ToArray(), 0, 4).Equals("RIFF", StringComparison.Ordinal))
            throw new InvalidOperationException("WAV header self-test failed.");

        var modelArgument = Array.IndexOf(args, "--model-path");
        if (modelArgument >= 0)
        {
            if (modelArgument + 1 >= args.Length)
                throw new ArgumentException("--model-path requires a file path.");
            var modelPath = Path.GetFullPath(args[modelArgument + 1]);
            using var http = new HttpClient();
            await EnsureModelAsync(modelPath, http);
            using var factory = WhisperFactory.FromPath(modelPath);
            using var processor = factory.CreateBuilder().WithLanguage("auto").Build();
            var silence = new byte[SampleRate * 2];
            var transcript = await TranscribeAsync(processor, silence);
            if (!string.IsNullOrEmpty(transcript))
                Console.WriteLine($"Whisper engine returned text for silence: {transcript}");
            Console.WriteLine("Whisper native runtime and model self-test passed.");
        }

        Console.WriteLine("ZERO voice listener self-test passed.");
        return 0;
    }
}
