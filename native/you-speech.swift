import Foundation
import Speech

// YOU Native macOS Speech-to-Text Helper
// Usage: you-speech <path-to-wav-or-m4a-file> [locale]
// Outputs JSON: {"ok": true, "text": "..."} or {"ok": false, "error": "..."}

func outputJson(_ dict: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: dict, options: []),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}

guard CommandLine.arguments.count >= 2 else {
    outputJson(["ok": false, "error": "Missing audio file path argument."])
    exit(1)
}

let audioPath = CommandLine.arguments[1]
let localeId = CommandLine.arguments.count >= 3 ? CommandLine.arguments[2] : Locale.current.identifier
let audioURL = URL(fileURLWithPath: audioPath)

guard FileManager.default.fileExists(atPath: audioPath) else {
    outputJson(["ok": false, "error": "Audio file not found."])
    exit(1)
}

let semaphore = DispatchSemaphore(value: 0)
var authStatus: SFSpeechRecognizerAuthorizationStatus = .notDetermined

SFSpeechRecognizer.requestAuthorization { status in
    authStatus = status
    semaphore.signal()
}
_ = semaphore.wait(timeout: .now() + 15)

guard authStatus == .authorized else {
    outputJson([
        "ok": false,
        "error": "macOS Speech Recognition permission not granted (status \(authStatus.rawValue)). Enable Speech Recognition for YOU in System Settings > Privacy & Security, or switch Voice Engine to OpenAI/Groq Whisper."
    ])
    exit(0)
}

guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeId)) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
    outputJson(["ok": false, "error": "Speech recognizer unavailable for locale."])
    exit(0)
}

guard recognizer.isAvailable else {
    outputJson(["ok": false, "error": "macOS Speech Recognizer is temporarily unavailable."])
    exit(0)
}

let request = SFSpeechURLRecognitionRequest(url: audioURL)
request.shouldReportPartialResults = false
if #available(macOS 10.15, *) {
    if recognizer.supportsOnDeviceRecognition {
        request.requiresOnDeviceRecognition = false
    }
}

let done = DispatchSemaphore(value: 0)
var finalText = ""
var finalError: String? = nil

recognizer.recognitionTask(with: request) { result, error in
    if let result = result {
        finalText = result.bestTranscription.formattedString
        if result.isFinal {
            done.signal()
        }
    }
    if let error = error {
        finalError = error.localizedDescription
        done.signal()
    }
}

let waitRes = done.wait(timeout: .now() + 30)
if waitRes == .timedOut {
    if !finalText.isEmpty {
        outputJson(["ok": true, "text": finalText])
    } else {
        outputJson(["ok": false, "error": "Speech recognition timed out."])
    }
    exit(0)
}

if !finalText.isEmpty {
    outputJson(["ok": true, "text": finalText])
} else {
    outputJson(["ok": false, "error": finalError ?? "No speech detected in audio."])
}
