import Foundation
func json(_ s: String) -> JSON { try! JSONSerialization.jsonObject(with: Data(s.utf8)) as! JSON }
let samples: [(String, String, String)] = [
    ("sk-ant-1", "Claude", #"{"content":[{"type":"thinking","thinking":"x"},{"type":"text","text":"Hola."}]}"#),
    ("sk-or-1", "OpenRouter", #"{"choices":[{"message":{"content":"Hola."}}]}"#),
    ("gsk_1", "Groq", #"{"choices":[{"message":{"content":"Hola."}}]}"#),
    ("AIza1", "Gemini", #"{"candidates":[{"content":{"parts":[{"text":"x","thought":true},{"text":"Hola."}]}}]}"#),
    ("AQ.1", "Gemini", #"{"candidates":[{"content":{"parts":[{"text":"Hola."}]}}]}"#),
    ("sk-proj-1", "OpenAI", #"{"output":[{"type":"reasoning"},{"content":[{"type":"output_text","text":"Hola."}]}]}"#)
]
for (key, name, reply) in samples {
    let p = provider(of: key)!
    precondition(p.name == name, key)
    precondition(p.read(json(reply)) == "Hola.", name)
    precondition(p.headers(key).values.contains { $0.hasSuffix(key) }, name)
    precondition(JSONSerialization.isValidJSONObject(p.body("eh hola")), name)
}
precondition(provider(of: "basura") == nil)
precondition(parseKeys("a\n b, a;c\r\n") == ["a", "b", "c"])
Keys.save("gsk_1\nsk-ant-1")
precondition(Keys.load() == "gsk_1\nsk-ant-1")
let mode = try! FileManager.default.attributesOfItem(atPath: Keys.file.path)[.posixPermissions] as! Int
precondition(mode == 0o600)
Keys.save("sk-ant-bogus")
// Real request with a made-up key: the server must answer "wrong key", not "bad address".
clean("eh hola que tal") { result in
    print("bogus key ->", result)
    if case .text = result, true { print("on-device model answered") }
    exit(0)
}
RunLoop.main.run()
