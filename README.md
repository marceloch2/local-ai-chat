# >_ local-ai-chat

**[▶ Try it](https://marceloch2.github.io/local-ai-chat/)**: small chat and vision models running 100% in your browser. No server, no API keys, nothing you type or show leaves the tab.

| Capability | Model | Download | Source |
| --- | --- | --- | --- |
| Chat | LFM2 350M Q4_K_M | 229 MB | Hugging Face |
| Chat | **Qwen3 0.6B Q4_K_M** (default) | 397 MB | this repo |
| Chat | Qwen3 1.7B Q4_K_M | 1.1 GB | Hugging Face |
| Vision | SmolVLM2 256M (Q4_K_M + mmproj Q8_0) | 235 MB | Hugging Face |
| Vision | **LFM2-VL 450M** (Q8_0 + mmproj Q8_0) | 483 MB | Hugging Face |
| Vision | SmolVLM 500M (Q8_0 + mmproj Q8_0) | 546 MB | Hugging Face |
| Voice | Device voice (Web Speech API, on-device voices preferred) | 0 MB | your OS |
| Voice | Kokoro-82M (q8 ONNX): **English (US)** | 92 MB | Hugging Face |
| Voice | Piper: **Dutch** (nl_BE-nathalie) and **Portuguese (BR)** (pt_BR-faber) | 63 MB each | Hugging Face |
| Voice | LFM3-Omni 2B (Q4_K_M + mmproj Q8_0): chats and speaks **English** | 1.6 GB | Hugging Face |

| Speech-to-text | Whisper tiny / base (q8 ONNX, Transformers.js): English, Dutch, Portuguese | 41 / 77 MB | Hugging Face |

Click 🎤, talk, click ■: Whisper transcribes on your device and sends it. Every reply has a 🔊 Speak button; pick the voice in the chat's title bar. Auto-speak reads replies aloud as they finish.


- **Models:** Qwen3-0.6B ([unsloth GGUF](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF), Apache-2.0) is hosted here in [`model/`](model/); the others stream straight from Hugging Face, because GitHub Pages sites are capped at about 1 GB
- **Runtime:** [wllama](https://github.com/ngxson/wllama) (llama.cpp → WebAssembly, WebGPU when available)
- **Hosting:** GitHub Pages. The GGUF is byte-split into 90 MB parts (GitHub's file limit is 100 MB) and re-joined in the browser, then cached with the Cache API so it only downloads once.

Re-create the parts from any GGUF:

```bash
split -b 90m -d -a 2 model.gguf model/qwen3-0.6b-q4_k_m.gguf.part
```

Then update `PARTS` and `TOTAL` (the file size in bytes) in `index.html`.
