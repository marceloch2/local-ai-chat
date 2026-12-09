# >_ local-ai-chat

**[▶ Try it](https://marceloch2.github.io/local-ai-chat/)** — Qwen3-0.6B running 100% in your browser. No server, no API keys, nothing you type leaves the tab.

- **Model:** [Qwen3-0.6B Q4_K_M](https://huggingface.co/unsloth/Qwen3-0.6B-GGUF) (~400 MB, Apache-2.0), hosted right here in [`model/`](model/)
- **Runtime:** [wllama](https://github.com/ngxson/wllama) (llama.cpp → WebAssembly, WebGPU when available)
- **Hosting:** GitHub Pages. The GGUF is byte-split into 90 MB parts (GitHub's file limit is 100 MB) and re-joined in the browser, then cached with the Cache API so it only downloads once.

Re-create the parts from any GGUF:

```bash
split -b 90m -d -a 2 model.gguf model/qwen3-0.6b-q4_k_m.gguf.part
```

Then update `PARTS` and `TOTAL` (the file size in bytes) in `index.html`.
