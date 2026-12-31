/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/background/llm.js"
/*!*******************************!*\
  !*** ./src/background/llm.js ***!
  \*******************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
/* harmony import */ var aws4fetch__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! aws4fetch */ "./node_modules/aws4fetch/dist/aws4fetch.esm.mjs");


class EventStreamParser {
    // https://smithy.io/2.0/aws/amazon-eventstream.html
    constructor() {
        this.buffer = new Uint8Array(0);
    }

    /**
     * @param {Uint8Array|Buffer} chunk
     * @returns {Array} messages parsed so far; a partial trailing message stays buffered
     */
    parse(chunk) {
        const newBuffer = new Uint8Array(this.buffer.length + chunk.length);
        newBuffer.set(this.buffer);
        newBuffer.set(chunk, this.buffer.length);
        this.buffer = newBuffer;

        const messages = [];

        while (this.buffer.length >= 16) { // minimum message size
            const totalLength = this.readInt32(0);

            if (this.buffer.length < totalLength) {
                console.log(this.buffer.length, totalLength);
                break; // wait for more data
            }

            const headersLength = this.readInt32(4);
            const headers = this.parseHeaders(12, headersLength);

            const payloadStart = 12 + headersLength;
            const payloadLength = totalLength - headersLength - 16; // prelude(8) + checksum(4) + message checksum(4)
            const payload = this.buffer.slice(payloadStart, payloadStart + payloadLength);

            messages.push({
                headers,
                payload: this.decodePayload(payload, headers)
            });

            this.buffer = this.buffer.slice(totalLength);
        }

        return messages;
    }

    readInt32(offset) {
        return (this.buffer[offset] << 24) |
            (this.buffer[offset + 1] << 16) |
            (this.buffer[offset + 2] << 8) |
            this.buffer[offset + 3];
    }

    parseHeaders(start, length) {
        const headers = {};
        let position = start;
        const end = start + length;

        while (position < end) {
            const nameLength = this.buffer[position++];
            const name = new TextDecoder().decode(
                this.buffer.slice(position, position + nameLength)
            );
            position += nameLength;

            const type = this.buffer[position++];
            const valueLength = (this.buffer[position] << 8) | this.buffer[position + 1];
            position += 2;

            const value = this.parseHeaderValue(
                type,
                this.buffer.slice(position, position + valueLength)
            );
            position += valueLength;

            headers[name] = value;
        }

        return headers;
    }

    parseHeaderValue(type, data) {
        switch (type) {
            case 0: // boolean false
                return true;
            case 1: // boolean true
                return false;
            case 2: // byte
                return data[0];
            case 3: // short
                return (data[0] << 8) | data[1];
            case 4: // integer
                return (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
            case 5: // long -- JS can't represent a full 64-bit int without loss
                return Number(new BigInt64Array(data.buffer)[0]);
            case 6: // byte array
                return data;
            case 7: // string
                return new TextDecoder().decode(data);
            case 8: // timestamp
                return new Date(Number(new BigInt64Array(data.buffer)[0]));
            default:
                throw new Error(`Unknown header value type: ${type}`);
        }
    }

    decodePayload(payload, headers) {
        const contentType = headers[':content-type'];

        if (!contentType) {
            return payload;
        }

        if (contentType === 'application/json') {
            return JSON.parse(new TextDecoder().decode(payload));
        }

        if (contentType.startsWith('text/')) {
            return new TextDecoder().decode(payload);
        }

        return payload;
    }
}

/*
 * Every provider returns a cancel function: aborting the fetch, not just the read,
 * matters because the model (and its cost) keeps running while the connection is
 * open. A cancelled request still reports through `fail`, so the caller's booking
 * is always released, even if the request never got as far as fetching.
 */

/*
 * Ensures a provider completes its caller exactly once, however the request ends.
 * The caller holds the shared `llmResponse` booking until completion, so a request
 * that never completes disables every LLM feature in that frame until reload --
 * every provider reports through `fail` rather than calling `opts.onComplete` directly.
 */
function completeOnce(opts) {
    let completed = false;
    const complete = (message) => {
        if (completed) {
            return;
        }
        completed = true;
        opts.onComplete(message);
    };
    return {
        complete,
        /*
         * Guarded the same as `complete`: a connect-timeout's `fail` triggers an abort,
         * whose own rejection calls `fail` again for the same request -- this stops
         * that second call from appending an "aborted" chunk after the real error.
         */
        fail: (msg) => {
            if (completed) {
                return;
            }
            completed = true;
            opts.onChunk(msg);
            opts.onComplete({});
        },
        // lets a read loop know whether it still needs to keep reading
        isDone: () => completed,
    };
}

/*
 * Bounds how long a provider waits to connect: on Safari a fetch to a dead
 * endpoint can hang forever instead of rejecting, leaving the caller stuck on its
 * last UI state and holding the `llmResponse` booking. Only the connect phase is
 * bounded -- callers clear the timer as soon as the fetch settles, so a
 * slow-but-live stream is never cut off.
 */
const CONNECT_TIMEOUT_MS = 20000;
function withConnectTimeout(abortCtrl, fail, providerLabel) {
    const timer = setTimeout(() => {
        abortCtrl.abort();
        fail(`Error: could not connect to ${providerLabel} (timed out after ${CONNECT_TIMEOUT_MS / 1000}s). Is it running and reachable?`);
    }, CONNECT_TIMEOUT_MS);
    return () => clearTimeout(timer);
}

let awsClient = null;
function bedrock(req, opts) {
    const abortCtrl = new AbortController();
    const { complete, fail, isDone } = completeOnce(opts);

    if (!awsClient) {
        /*
         * Names all three fields since a config missing any one registers no client
         * at all; mentions reloading since credentials come from page snippets that
         * must run again for this background to see them.
         */
        fail("Bedrock is not set up in this browser: settings.llm.bedrock needs accessKeyId, secretAccessKey and model, all three of them. If you have set them, reload the page so your snippets run again.");
        return () => abortCtrl.abort();
    }

    /*
     * A thinking block with neither text nor signature is dropped before it is
     * sent: Bedrock refuses the whole request over one ("each thinking block must
     * contain thinking"), and it carries nothing a model could use. Builds that
     * ignored the thinking deltas stored exactly such blocks, and a stored
     * conversation is reloaded and re-sent with every new question, so cleaning
     * them where they are made is not enough.
     */
    const isEmptyThinking = (c) => c && c.type === "thinking" && !c.thinking && !c.signature;
    function transformMessages(messages) {
        return messages.map((m) => {
            if (typeof(m.content) === "string") {
                return {"role": m.role, "content": [ {"type": "text", "text": m.content} ]};
            } else if (Array.isArray(m.content) && m.content.some(isEmptyThinking)) {
                return Object.assign({}, m, {"content": m.content.filter((c) => !isEmptyThinking(c))});
            } else {
                return m;
            }
        }).filter((m) => !Array.isArray(m.content) || m.content.length > 0);
    }

    const parser = new EventStreamParser();

    const clearConnectTimeout = withConnectTimeout(abortCtrl, fail, 'Bedrock');

    awsClient.fetch(`https://bedrock-runtime.us-west-2.amazonaws.com/model/${awsClient.bedrockModel}/invoke-with-response-stream`, {
        method: 'POST',
        headers: {
            "accept": "application/vnd.amazon.eventstream",
            "Content-Type": "application/json",
            "x-amzn-bedrock-accept": "*/*",
        },
        aws: {
            service: "bedrock",
        },
        signal: abortCtrl.signal,
        body: JSON.stringify({
            "anthropic_version": "bedrock-2023-05-31",
            "max_tokens": 4096,
            "tools": req.tools,
            // `tool_choice: "none"` ends tool calling for this turn, but `tools` must
            // stay declared -- the conversation already carries tool_use/tool_result
            // blocks, which are rejected without it.
            "tool_choice": req.tool_choice,
            "system": req.messages[0].content,
            "messages": transformMessages(req.messages.slice(1))
        })
    }).then(response => {
        clearConnectTimeout();
        const reader = response.body.getReader();

        let content_block = {};
        let message = {};

        // A tool call with no arguments streams no input_json_delta at all, leaving
        // this "" -- JSON.parse("") throws, which would otherwise kill the stream.
        function parseToolInput(raw) {
            if (!raw || !raw.trim()) {
                return {};
            }
            try {
                return JSON.parse(raw);
            } catch (e) {
                // truncated, e.g. the response hit max_tokens mid-arguments
                opts.onChunk(`\n\n**Warning:** ${content_block.name} was called with incomplete arguments.\n\n`);
                return {};
            }
        }

        function handleEvent(e) {
            switch (e.type) {
                case "message_start":
                    message = { "role": e.message.role, "content": [] };
                    break;
                case "content_block_start":
                    // every block type is kept, not just text/tool_use, so
                    // content_block_stop never re-pushes a stale previous block
                    content_block = e.content_block || {};
                    if (content_block.type === "text") {
                        opts.onChunk(content_block.text);
                    } else if (content_block.type === "tool_use") {
                        content_block.input_json = "";
                    }
                    break;
                case "content_block_delta":
                    switch (e.delta.type) {
                        case "text_delta":
                            opts.onChunk(e.delta.text);
                            content_block.text = (content_block.text || "") + e.delta.text;
                            break;
                        case "input_json_delta":
                            content_block.input_json = (content_block.input_json || "") + e.delta.partial_json;
                            break;
                        // A thinking block goes back verbatim in the next request of a
                        // tool loop, and Bedrock refuses one without its text and
                        // signature ("each thinking block must contain thinking"): both
                        // arrive only as deltas, so neither may be dropped even though
                        // nothing here shows the thinking.
                        case "thinking_delta":
                            content_block.thinking = (content_block.thinking || "") + e.delta.thinking;
                            break;
                        case "signature_delta":
                            content_block.signature = (content_block.signature || "") + e.delta.signature;
                            break;
                    }
                    break;
                case "content_block_stop":
                    if (content_block.type === "tool_use") {
                        content_block.input = parseToolInput(content_block.input_json);
                        delete content_block.input_json;
                    }
                    if (message.content) {
                        message.content.push(content_block);
                    }
                    content_block = {};
                    break;
                case "message_stop":
                    complete(message);
                    break;
            }
        }

        function readStream() {
            reader.read().then(({done, value}) => {
                if (done) {
                    // stream ended without message_stop (e.g. connection dropped) -- still release the caller
                    if (!isDone()) {
                        fail("\n\n**Warning:** the response ended unexpectedly.");
                    }
                    return;
                }

                for (var m of parser.parse(value)) {
                    if (m.headers[":message-type"] === "exception") {
                        fail(m.payload.message);
                        return;
                    }
                    handleEvent(JSON.parse(atob(m.payload.bytes)));
                }

                if (isDone()) {
                    return;
                }
                readStream();
            }).catch(error => {
                // unobserved otherwise: this chain isn't returned to the outer promise
                fail(`Error: ${error.message}`);
            });
        }

        if (response.status == 200) {
            readStream();
        } else {
            // error body isn't an event stream -- read as text; release caller even if this read rejects
            reader.read().then(({done, value}) => {
                fail(value ? new TextDecoder().decode(value) : `Error ${response.status}: no response body`);
            }).catch(error => fail(`Error ${response.status}: ${error.message}`));
        }
    }).catch(error => {
        clearConnectTimeout();
        fail(`Error: ${error.message}`);
    });

    return () => abortCtrl.abort();
}

bedrock.init = function(opts) {
    const clientOpts = {
        accessKeyId: opts.accessKeyId,
        secretAccessKey: opts.secretAccessKey,
        sessionToken: opts.sessionToken,
    };
    awsClient = new aws4fetch__WEBPACK_IMPORTED_MODULE_0__.AwsClient(clientOpts);
    awsClient.bedrockModel = opts.model;
}

/*
 * Splits a byte stream into lines. A read may end anywhere, even inside a character,
 * so an unfinished line is kept for the next read. Call it without a value at the end
 * of the stream to get the last line.
 */
function lineSplitter() {
    const decoder = new TextDecoder();
    let rest = '';
    return (value) => {
        rest += value ? decoder.decode(value, { stream: true }) : decoder.decode();
        const lines = rest.split('\n');
        rest = value ? lines.pop() : '';
        return lines.map((l) => l.trim()).filter(Boolean);
    };
}

function ollama(req, opts) {
    const nextLines = lineSplitter();
    const abortCtrl = new AbortController();
    const { complete, fail, isDone } = completeOnce(opts);

    const clearConnectTimeout = withConnectTimeout(abortCtrl, fail, 'Ollama');

    fetch('http://localhost:11434/api/chat', {
        method: 'POST',
        signal: abortCtrl.signal,
        body: JSON.stringify({
            "model": ollama.model || 'qwen2.5-coder:32b',
            "tools": req.tools,
            // forwarded on a best-effort basis -- Ollama's /api/chat doesn't document
            // `tool_choice`, so nothing may depend on it being honoured.
            "tool_choice": req.tool_choice,
            "messages": req.messages
        })
    }).then(response => {
        clearConnectTimeout();
        const reader = response.body.getReader();

        let toolCalls = [];
        let content = "";
        function readStream() {
            reader.read().then(({done, value}) => {
                for (const line of nextLines(done ? undefined : value)) {
                    let o;
                    try {
                        o = JSON.parse(line);
                    } catch (e) {
                        console.error('Error parsing line:', e, line);
                        continue;
                    }
                    if (o.error) {
                        fail(o.error);
                        return;
                    }
                    if (o.message?.content) {
                        content += o.message.content;
                        opts.onChunk(o.message.content);
                    }
                    if (o.message?.tool_calls) {
                        toolCalls.push(...o.message.tool_calls);
                    }
                    if (o.done) {
                        // `content` already includes this final delta, so it's the whole answer
                        complete(Object.assign({ role: "assistant" }, o.message, {
                            content,
                            tool_calls: toolCalls,
                        }));
                        return;
                    }
                }

                if (done) {
                    // stream ended without a done line (e.g. ollama restarted) -- still release the caller
                    if (!isDone()) {
                        fail("\n\n**Warning:** the response ended unexpectedly.");
                    }
                    return;
                }

                readStream();
            }).catch(error => {
                // unobserved otherwise: this chain isn't returned to the outer promise
                fail(`Error: ${error.message}`);
            });
        }

        if (response.status == 403) {
            fail("403 Forbidden, please restart Ollama with `OLLAMA_ORIGINS=chrome-extension://*`.");
        } else if (response.status !== 200) {
            fail(`Error ${response.status}: ollama refused the request.`);
        } else {
            readStream();
        }
    }).catch(error => {
        clearConnectTimeout();
        fail(`Error: ${error.message}`);
    });

    return () => abortCtrl.abort();
}

const customClients = {};

function openAICompatible(req, opts, client) {
    const nextLines = lineSplitter();
    const abortCtrl = new AbortController();
    const { complete, fail } = completeOnce(opts);

    if (!client) {
        fail('Please set up the provider correctly.');
        return () => abortCtrl.abort();
    }
    if (!client.serviceUrl) {
        fail('Please set service URL correctly.');
        return () => abortCtrl.abort();
    }
    if (!client.apiKey) {
        fail(`Please set api key for ${client.name || 'the provider'} correctly.`);
        return () => abortCtrl.abort();
    }
    if (!client.model) {
        fail('Please set model correctly.');
        return () => abortCtrl.abort();
    }

    const clearConnectTimeout = withConnectTimeout(abortCtrl, fail, client.name || 'the provider');

    /*
     * Joins EVERY text block, not just the first: a turn carried over from another
     * provider can hold text both before and after a tool call, and keeping only
     * block 0 would silently drop part of the answer. `tool_calls`/`tool_call_id`
     * are kept too, since a replayed tool conversation is rejected without them.
     */
    const textOf = content => (content || [])
        .filter(c => c && c.type === 'text' && c.text)
        .map(c => c.text)
        .join('\n\n');
    const transformMessages = msgs => msgs.map((m) => {
        const out = {
            role: m.role,
            content: typeof m.content === 'string' ? m.content : textOf(m.content),
        };
        if (m.tool_calls) {
            out.tool_calls = m.tool_calls;
        }
        if (m.tool_call_id) {
            out.tool_call_id = m.tool_call_id;
        }
        return out;
    });

    fetch(client.serviceUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${client.apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: client.model,
            stream: true,
            tools: req.tools,
            // "none" ends tool calling for this turn while leaving `tools` declared,
            // since earlier turns of this conversation still refer to it
            tool_choice: req.tool_choice,
            messages: transformMessages(req.messages),
        }),
        signal: abortCtrl.signal,
    })
        .then(resp => {
            clearConnectTimeout();
            const reader = resp.body.getReader();
            let contentBlock = { type: 'text', text: '' };
            let fullContent = '';
            let emittedLen = 0;
            let afterThink = false;

            if (resp.status !== 200) {
                // error body isn't SSE -- the loop below would find no `data:` line and never release the caller
                reader.read().then(({ value }) => {
                    fail(`Error ${resp.status}: ${value ? new TextDecoder().decode(value) : 'no response body'}`);
                }).catch(err => fail(`Error ${resp.status}: ${err.message}`));
                return;
            }

            const addContent = (txt) => {
                fullContent += txt;
                let clean = fullContent;
                while (true) {
                    const start = clean.indexOf('<think>');
                    if (start === -1) break;
                    const end = clean.indexOf('</think>', start);
                    if (end === -1) break;
                    clean = clean.slice(0, start) + clean.slice(end + 7);
                    afterThink = true;
                }
                const lastStart = clean.lastIndexOf('<think>');
                if (lastStart !== -1) {
                    clean = clean.slice(0, lastStart);
                }
                if (clean.length > emittedLen) {
                    let emitText = clean.slice(emittedLen);
                    emittedLen = clean.length;
                    if (afterThink) {
                        const stripped = emitText.replace(/^\s+/, '');
                        if (stripped.length === 0) {
                            return;
                        }
                        emitText = stripped;
                        afterThink = false;
                    }
                    opts.onChunk(emitText);
                    contentBlock.text += emitText;
                }
            };

            // tool calls stream in fragments keyed by `index` -- accumulate each slot rather than replace it
            const toolCalls = [];
            const addToolCallDeltas = (deltas) => {
                deltas.forEach((d, n) => {
                    const at = d.index === undefined ? n : d.index;
                    if (!toolCalls[at]) {
                        toolCalls[at] = { id: '', type: 'function', function: { name: '', arguments: '' } };
                    }
                    const call = toolCalls[at];
                    if (d.id) {
                        call.id = d.id;
                    }
                    if (d.function && d.function.name) {
                        call.function.name += d.function.name;
                    }
                    if (d.function && d.function.arguments) {
                        call.function.arguments += d.function.arguments;
                    }
                });
            };

            const finish = () => {
                const message = { role: 'assistant', content: [contentBlock] };
                const calls = toolCalls.filter(Boolean);
                if (calls.length > 0) {
                    // tool results are keyed by id -- give one to a provider that streamed none
                    message.tool_calls = calls.map((c, n) => (
                        c.id ? c : Object.assign({}, c, { id: `call_${n}` })
                    ));
                }
                complete(message);
            };

            const readStream = () => {
                reader.read()
                    .then(({ done, value }) => {
                        const dataPat = /^data: /;
                        for (const line of nextLines(done ? undefined : value)) {
                            if (!dataPat.test(line)) {
                                continue;
                            }
                            const data = line.replace(dataPat, '');
                            if (data === '[DONE]') {
                                finish();
                                return;
                            }
                            try {
                                const o = JSON.parse(data);
                                const delta = o.choices?.[0]?.delta;
                                if (delta?.content) {
                                    addContent(delta.content);
                                }
                                if (delta?.tool_calls) {
                                    addToolCallDeltas(delta.tool_calls);
                                }
                            } catch (e) {
                                console.error('Error parsing chunk:', e);
                            }
                        }

                        if (done) {
                            // not every provider sends `[DONE]` before closing
                            finish();
                            return;
                        }

                        readStream();
                    })
                    .catch(err => {
                        // abort is reported too so the caller is always released; only the
                        // log is skipped, since a cancellation isn't a fault
                        if (err.name !== 'AbortError') {
                            console.error('Stream error:', err);
                        }
                        fail(`Error: ${err.message}`);
                    });
            };

            readStream();
        })
        .catch(err => {
            clearConnectTimeout();
            if (err.name !== 'AbortError') {
                console.error('Fetch error:', err);
            }
            fail(`Error: ${err.message}`);
        });

    return () => abortCtrl.abort();
}

function custom(req, opts) {
    return openAICompatible(req, opts, customClients[req.provider]);
}

custom.register = function(name, client) {
    customClients[name] = client;
};

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = ({
    bedrock,
    ollama,
    custom,
});


/***/ },

/***/ "./src/background/nvim.js"
/*!********************************!*\
  !*** ./src/background/nvim.js ***!
  \********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   createNvimServer: () => (/* binding */ createNvimServer)
/* harmony export */ });
/* harmony import */ var _common_utils_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../common/utils.js */ "./src/common/utils.js");


function generatePassword() {
    const random = new Uint32Array(8);
    self.crypto.getRandomValues(random);
    return Array.from(random).join("");
}

// Connects to the native messaging host that runs neovim (src/nvim/server) and
// returns the handle Chrome and Firefox pass to start() as `browser.nvimServer`;
// Safari has no such host and passes none.
//
// `instance` (a promise of {url, nm}) is DELETED when the editor is unavailable --
// its absence is how the rest of the extension knows.
//
// `ready` means the host has answered, and the editor is offered on that: a pending
// or dropped connection may have no host behind it.
//
// `request` shares this connection, so one neovim answers both the editor and every
// settings read.
function createNvimServer() {
    const nvimServer = {ready: false};
    let nativeConnected = false;

    // Without a growing delay, a host that dies as it starts is relaunched as fast
    // as the OS can fail it. Never gives up, so fixing the host recovers on its own.
    const RECONNECT_DELAY_MS = 1000;
    const RECONNECT_DELAY_MAX_MS = 30000;
    let reconnectDelay = RECONNECT_DELAY_MS;

    // Keyed by request id, because the editor and a settings read are outstanding at
    // once and a reply says nothing else about which one it answers.
    const pending = new Map();
    let nextRequestId = 1;

    // `reachable` resolves on the host's first message of any kind, and rejects if
    // the connection drops before one. Requests wait on it rather than on `instance`,
    // which also needs the editor's websocket server to come up.
    let port = null;
    let reachable = null;

    // The browser's reason for the last disconnect, reported to a request that
    // arrives while `port` is null.
    let lastFailure = "";

    // Resolver of a pending `instance`, so every attempt of one retry run settles
    // the SAME promise a caller is already holding.
    let settleInstance = null;

    // An `instance` left resolved across a retry hands out the port that just died,
    // so a pending one takes its place before each attempt.
    function armInstance() {
        if (settleInstance) {
            return;
        }
        nvimServer.instance = new Promise((resolve) => {
            settleInstance = resolve;
        });
    }

    function rejectPending(reason) {
        const waiting = Array.from(pending.values());
        pending.clear();
        waiting.forEach((entry) => entry.reject(new Error(reason)));
    }

    // Hands `resp` to the request it answers, if any. Returns whether it did, so
    // the caller can fall through to the editor's own handling.
    function deliver(resp) {
        if (resp.id !== undefined && pending.has(resp.id)) {
            const entry = pending.get(resp.id);
            pending.delete(resp.id);
            entry.resolve(resp);
            return true;
        }
        if (resp.id !== undefined) {
            return false;
        }
        // Only a new enough server.lua echoes the id. Without one, the reply can
        // only belong to the single outstanding request -- except the editor's own,
        // which never goes through request() and is told apart by shape.
        const isEditorReply = resp.res && (resp.res.event || resp.res.mode);
        if (pending.size === 1 && !isEditorReply) {
            const [id, entry] = Array.from(pending.entries())[0];
            pending.delete(id);
            entry.resolve(resp);
            return true;
        }
        return false;
    }

    function startNative() {
        let markReachable;
        let markUnreachable;
        reachable = new Promise((resolve, reject) => {
            markReachable = resolve;
            markUnreachable = reject;
        });
        // Nothing need be waiting on it, and an unobserved rejection is logged as an
        // error.
        reachable.catch(() => {});

        const nm = chrome.runtime.connectNative(_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_HOST_NAME);
        port = nm;
        const password = generatePassword();
        nm.onDisconnect.addListener((disconnected) => {
            // Firefox reports it on the port, Chrome in runtime.lastError.
            const reason = (disconnected && disconnected.error && disconnected.error.message)
                || (chrome.runtime.lastError && chrome.runtime.lastError.message)
                || "";
            nvimServer.ready = false;
            if (port === nm) {
                port = null;
            }
            const failure = reason || "the connection to neovim was lost";
            lastFailure = failure;
            markUnreachable(new Error(failure));
            // A request on a dead port is never answered. One made during the wait
            // below is refused by `port` being null, since `reachable` stays resolved
            // once a host has spoken.
            rejectPending(failure);
            if (nativeConnected) {
                armInstance();
                const delay = reconnectDelay;
                reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_DELAY_MAX_MS);
                setTimeout(startNative, delay);
            } else {
                delete nvimServer.instance;
                settleInstance = null;
                (0,_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.LOG)("warn", "Failed to connect neovim"
                    + (reason ? ": " + reason : "")
                    + ". See src/nvim/server/Readme.md to install the native"
                    + " messaging host; neovim must be 0.5 or above.");
            }
        });
        nm.onMessage.addListener(async (resp) => {
            markReachable();
            // A host that answered got up, so its next failure starts the delay over.
            reconnectDelay = RECONNECT_DELAY_MS;
            if (deliver(resp)) {
                return;
            }
            if (resp.status === true) {
                nativeConnected = true;
                // A host that does not know a command answers with no `res`, and a
                // throw in here goes unreported.
                if (resp.res && resp.res.event === "serverStarted") {
                    const url = `127.0.0.1:${resp.res.port}/${password}`;
                    nvimServer.ready = true;
                    if (settleInstance) {
                        const settle = settleInstance;
                        settleInstance = null;
                        settle({url, nm});
                    }
                }
            } else if (resp.err) {
                (0,_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.LOG)("error", resp.err);
            }
        });
        nm.postMessage({
            startServer: true,
            password
        });
    }

    // Resolves with the host's reply to `message`; rejects when the host cannot be
    // reached.
    //
    // No deadline here -- the caller owns that, and two would let the shorter one
    // decide which reason is reported. `signal` releases the entry: one held after
    // the caller gives up can no longer be matched to a reply carrying no id.
    nvimServer.request = function(message, {signal} = {}) {
        return Promise.resolve(reachable).then(() => {
            if (signal && signal.aborted) {
                throw new Error("the request was abandoned");
            }
            if (!port) {
                throw new Error(lastFailure || "the connection to neovim is not open");
            }
            return new Promise((resolve, reject) => {
                const id = nextRequestId++;
                pending.set(id, {resolve, reject});
                if (signal) {
                    signal.addEventListener("abort", () => {
                        if (pending.delete(id)) {
                            reject(new Error("the request was abandoned"));
                        }
                    }, {once: true});
                }
                port.postMessage(Object.assign({}, message, {id}));
            });
        });
    };

    armInstance();
    startNative();
    return nvimServer;
}




/***/ },

/***/ "./src/background/start.js"
/*!*********************************!*\
  !*** ./src/background/start.js ***!
  \*********************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   _save: () => (/* binding */ _save),
/* harmony export */   dictFromArray: () => (/* binding */ dictFromArray),
/* harmony export */   extendObject: () => (/* binding */ extendObject),
/* harmony export */   getSubSettings: () => (/* binding */ getSubSettings),
/* harmony export */   start: () => (/* binding */ start)
/* harmony export */ });
/* harmony import */ var _common_utils_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../common/utils.js */ "./src/common/utils.js");
/* harmony import */ var _llm_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./llm.js */ "./src/background/llm.js");



function request(url, onReady, headers, data, onException) {
    headers = headers || {};
    const CHARTSET_RE = /(?:charset|encoding)\s*=\s*['"]? *([\w\-]+)/i;

    // Firefox lets no add-on fetch local files. The browser reads the one the user chose.
    if (/^file:/i.test(url)) {
        browser.surfingkeysNative.readConfigFile(url).then(onReady, onException);
        return;
    }

    fetch(url, {
        method: (data !== undefined) ? "POST" : "GET",
        headers,
        body: data,
    }).then(res => {
        const cs = res.headers.get('content-type') ? res.headers.get('content-type').match(CHARTSET_RE) : [];

        return Promise.all([
            Promise.resolve(cs && cs.length > 1 ? cs[1] : "utf-8"),
            res.arrayBuffer()
        ])
    }).then(res => {
        const decoder = new TextDecoder(res[0]);
        const content = decoder.decode(res[1]);
        onReady(content);
    }).catch(exp => {
        onException && onException(exp);
    });
}

// Without a deadline, a host that stays alive but answers nothing leaves getSettings
// unanswered and the page runs no user settings at all.
const NATIVE_SETTINGS_TIMEOUT = 5000;

// Callbacks waiting on the read that is currently running, or null when none is.
let nativeSettingsWaiters = null;

// The long-lived connection to neovim, when this browser has one. Module-level
// because _save() reads the file too, from outside start()'s scope.
let nativeHost = null;

// Turns one native reply into onReady or onException. The nvim host wraps every
// reply as {status, res, id}; the Safari app answers with the payload itself.
function deliverNativeSettings(response, onReady, onException) {
    const reply = (response && response.res) || response;
    // status false means the host itself threw, so `res` is a STRING with no
    // `.error`. Checked first, or a lua error the host already named is reported as
    // an out-of-date server.lua.
    if (response && response.status === false) {
        onException(typeof reply === "string" && reply
            ? reply
            : "the native app failed to read the file");
    } else if (!reply) {
        onException("no response from the native app");
    } else if (reply.error) {
        onException(reply.error);
    } else if (typeof reply.data === "string") {
        onReady(reply.data);
    } else {
        onException("the native app did not return the file, please update it");
    }
}

// Asks the native app for ~/.surfingkeys.js, which the extension cannot read itself:
// Safari can fetch no file:// URL, and elsewhere the browser will not tell us where
// the user's home directory is.
//
// Over the neovim connection when there is one, so one process serves the editor and
// the read. sendNativeMessage is for Safari, whose host is its containing app; on
// Chrome and Firefox it would start `nvim --headless` once per read.
//
// Concurrent callers share one read, since a full settings load happens once per
// FRAME. Only OVERLAPPING reads are shared, so an edit to ~/.surfingkeys.js takes
// effect on the next page load.
//
// onException gets the native side's own message: no host, no such file, an old
// server.lua and no answer at all need different fixes.
function readNativeSettings(onReady, onException) {
    if (nativeSettingsWaiters) {
        nativeSettingsWaiters.push({onReady, onException});
        return;
    }
    const waiters = [{onReady, onException}];
    nativeSettingsWaiters = waiters;

    // Whichever of the deadline and the reply lands first ends the read for everyone:
    // a reply arriving afterwards must not hand the page settings it has been told it
    // is not getting. The waiter list is cleared before the callbacks run, so one that
    // reads again from its own callback starts a fresh read.
    //
    // Giving up is told to the neovim connection too, which has no deadline of its own
    // and would hold the request for the next read to trip over.
    let settled = false;
    const abandon = new AbortController();
    const finish = function(method, arg) {
        if (settled) {
            return;
        }
        settled = true;
        clearTimeout(timer);
        abandon.abort();
        nativeSettingsWaiters = null;
        waiters.forEach(function(waiter) {
            waiter[method](arg);
        });
    };
    const timer = setTimeout(function() {
        finish("onException", `the native app did not answer within ${NATIVE_SETTINGS_TIMEOUT / 1000} seconds`);
    }, NATIVE_SETTINGS_TIMEOUT);
    const onReply = (response) => deliverNativeSettings(response,
        (data) => finish("onReady", data),
        (reason) => finish("onException", reason));

    if (nativeHost && nativeHost.request) {
        // No fallback to a one-off process when this connection is unusable: the
        // point of sending it here is that there is ONE neovim.
        nativeHost.request({command: "Settings.read"}, {signal: abandon.signal}).then(onReply, function(error) {
            finish("onException", error && error.message ? error.message : String(error));
        });
        return;
    }

    try {
        chrome.runtime.sendNativeMessage(_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_HOST_NAME, {command: "Settings.read"}, function(response) {
            if (chrome.runtime.lastError) {
                finish("onException", chrome.runtime.lastError.message);
                return;
            }
            onReply(response);
        });
    } catch (e) {
        finish("onException", e.toString());
    }
}

function dictFromArray(arry, val) {
    var dict = {};
    arry.forEach(function(h) {
        dict[h] = val;
    });
    return dict;
}

function extendObject(target, ss) {
    for (var k in ss) {
        target[k] = ss[k];
    }
}

function getSubSettings(set, keys) {
    var subset;
    if (!keys) {
        // if null/undefined/""
        subset = set;
    } else {
        if ( !(keys instanceof Array) ) {
            keys = [ keys ];
        }
        subset = {};
        keys.forEach(function(k) {
            subset[k] = set[k];
        });
    }
    return subset;
}

function _save(storage, data, cb) {
    if (storage === chrome.storage.sync) {
        // don't store snippets from localPath into sync storage, since sync storage has its quota.
        if (data.localPath) {
            delete data.snippets;
            delete data.localPath;
        }
        if (Object.keys(data).length > 1) {
            storage.set(data, cb);
        }
    } else {
        if (data.localPath) {
            delete data.snippets;
            const cacheSnippets = function(resp) {
                data.snippets = resp;
                storage.set(data, cb);
            };
            // `data` carries no `snippets` key, so the copy already in storage stays:
            // the settings being saved are unrelated to the file.
            const saveWithoutSnippets = function() {
                storage.set(data, cb);
            };
            // try to fetch snippets from localPath and cache it in local storage.
            if (data.localPath === _common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_LOCAL_PATH) {
                readNativeSettings(cacheSnippets, saveWithoutSnippets);
            } else {
                request(data.localPath, cacheSnippets, undefined, undefined, saveWithoutSnippets);
            }
        } else {
            storage.set(data, cb);
        }
    }
}

function _registerLlmProviders(llmConf) {
    if (!llmConf) {
        return;
    }
    if (llmConf.ollama && llmConf.ollama.model) {
        _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"].ollama.model = llmConf.ollama.model;
    }
    if (llmConf.bedrock
        && llmConf.bedrock.accessKeyId
        && llmConf.bedrock.secretAccessKey
        && llmConf.bedrock.model) {
        _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"].bedrock.init(llmConf.bedrock);
    }
    if (llmConf.custom) {
        const reservedNames = ['bedrock', 'ollama', 'custom'];
        for (const name in llmConf.custom) {
            if (llmConf.custom.hasOwnProperty(name) && llmConf.custom[name].serviceUrl) {
                if (reservedNames.indexOf(name) !== -1) {
                    console.warn(`[Surfingkeys] "${name}" is a built-in LLM provider, skipped as a custom provider.`);
                    continue;
                }
                _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"].custom.register(name, llmConf.custom[name]);
                _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"][name] = _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"].custom;
            }
        }
    }
}

/*
 * Store what the snippets carry, and report whether they carried anything at all --
 * the caller uses that to decide whether this is now the newest word on the
 * providers, see `llmProvidersFromSnippets`.
 */
function _persistLlmProviderConfig(llmConf) {
    const persistable = { custom: llmConf.custom || {} };
    if (llmConf.ollama && llmConf.ollama.model) {
        persistable.ollama = { model: llmConf.ollama.model };
    }
    if (llmConf.bedrock
        && llmConf.bedrock.accessKeyId
        && llmConf.bedrock.secretAccessKey
        && llmConf.bedrock.model) {
        // credentials live in the user's snippets (also stored in chrome.storage),
        // so persist them too; the bedrock client cannot be re-initialised after a
        // background restart without them.
        persistable.bedrock = llmConf.bedrock;
    }
    // an empty or missing llm config means the snippets carried no providers,
    // so leave whatever was stored alone.
    if (llmConf.custom === undefined
        && !(llmConf.ollama && llmConf.ollama.model)
        && !persistable.bedrock) {
        return false;
    }
    chrome.storage.local.set({ _llmProviderConfig: persistable });
    return true;
}

function start(browser) {
    var self = {};

    // Claimed before the first settings load below, so even that read goes over the
    // editor's connection.
    nativeHost = browser.nvimServer || null;

    const isMV3 = chrome.runtime.getManifest().manifest_version === 3;

    var tabHistory = [],
        tabHistoryIndex = 0,
        chromelikeNewTabPosition = 0,
        historyTabAction = false;

    // data by tab id
    var tabActivated = {},
        tabMessages = {},
        tabURLs = {},
        tabIconStatus = {};

    /*
     * Hand a Chrome MV3 user script the scope naming its document's DOM-event
     * channels (see skEventName in runtime.js). The user script runs in that same
     * document but in a JS world of its own, so it cannot see the scope the content
     * script drew there, and page script cannot send an extension message at all --
     * this is the one path the scope travels.
     *
     * Asked of the content script in the sender's own frame rather than served from a
     * table here: this background is a service worker Chrome kills whenever it
     * pleases, and nothing here can re-derive a scope it has forgotten, so a
     * remembered one would leave the user script in an already-loaded frame unable to
     * ever learn the name and its snippets quiet until the page was reloaded.
     */
    self.getChannelScope = function(message, sender, sendResponse) {
        // terminal: asking again cannot conjure a frame the sender never named, and
        // the caller would otherwise spend its whole retry budget on it.
        if (!sender.tab || typeof sender.frameId !== "number") {
            return { error: "no frame to ask", terminal: true };
        }
        // documentId when Chrome gives one: a frame reuses its frameId across
        // navigations, so mid-navigation the frameId can name the document that
        // replaced the sender's, whose scope names channels nobody listens on.
        const target = sender.documentId
            ? { documentId: sender.documentId }
            : { frameId: sender.frameId };
        try {
            chrome.tabs.sendMessage(sender.tab.id, { subject: "getChannelScope" }, target, function(res) {
                if (chrome.runtime.lastError) {
                    // The document did not answer. Its content script registers this
                    // handler at document_start, so a failure here is worth another
                    // ask; the caller decides when to stop.
                    _response(message, sendResponse, { error: chrome.runtime.lastError.message });
                } else if (!res || typeof res.scope !== "string") {
                    _response(message, sendResponse, { error: "the frame did not answer" });
                } else {
                    _response(message, sendResponse, { scope: res.scope });
                }
            });
        } catch (e) {
            return { error: e.message };
        }
    };

    var newTabUrl = browser._setNewTabUrl();

    var conf = {
        llm: { },
        focusAfterClosed: "right",
        tabsMRUOrder: true,
        newTabPosition: 'default',
        showTabIndices: false,
        interceptedErrors: []
    };

    var bookmarkFolders = [];
    function getFolders(tree, root) {
        var cd = root;
        if (tree.title !== "" && (!tree.hasOwnProperty('url') || tree.url === undefined)) {
            cd += "/" + tree.title;
            bookmarkFolders.push({id: tree.id, title: cd + "/"});
        }
        if (tree.hasOwnProperty('children')) {
            for (var i = 0; i < tree.children.length; ++i) {
                getFolders(tree.children[i], cd);
            }
        }
    }

    function createBookmark(page, onCreated) {
        if (page.path.length) {
            chrome.bookmarks.create({
                'parentId': page.folder,
                'title': page.path.shift()
            }, function(newFolder) {
                page.folder = newFolder.id;
                createBookmark(page, onCreated);
            });
        } else {
            chrome.bookmarks.create({
                'parentId': page.folder,
                'title': page.title,
                'url': page.url
            }, function(ret) {
                onCreated(ret);
            });
        }
    }

    function loadSettings(keys, cb) {
        var tmpSet = {
            blocklist: {},
            marks: {},
            findHistory: [],
            cmdHistory: [],
            sessions: {},
            proxyMode: 'clear',
            autoproxy_hosts: [],
            proxy: []
        };

        browser.loadRawSettings(keys, function(set) {
            if (typeof(set.proxy) === "string") {
                set.proxy = [set.proxy];
                set.autoproxy_hosts = [set.autoproxy_hosts];
            }
            if (set.localPath) {
                readSnippets(set.localPath, function(resp) {
                    set.snippets = resp;
                    cb(set);
                }, function (reason) {
                    // The cached snippets stay in `set`, so the last copy read keeps
                    // working while the banner says what went wrong.
                    const from = set.localPath === _common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_LOCAL_PATH ? "~/.surfingkeys.js" : set.localPath;
                    set.error = "Failed to read snippets from " + from + (reason ? ": " + reason : "");
                    cb(set);
                });
            } else {
                cb(set);
            }
        }, tmpSet);
    }

    loadSettings(null, function(data) {
        browser._applyProxySettings(data);
    });

    /*
     * The LLM providers, read back from storage at every start.
     *
     * They are configured in the user's snippets, which run in a page, so a
     * registration lives only in the memory of this process -- and an MV3 service
     * worker is evicted as soon as it has been idle for a while. The stored copy that
     * `_persistLlmProviderConfig` leaves behind is what survives that, and this reads
     * it back.
     *
     * Everything that answers about providers waits for this read, because the
     * message that WAKES the worker is delivered before it finishes: a chat sent
     * after an idle period would otherwise be answered from an empty registry --
     * "Please set up bedrock correctly" for credentials the user had configured, a
     * custom provider reported as not implemented, or ollama quietly falling back to
     * its built-in default model.
     *
     * Read straight from storage rather than from inside `loadSettings`: that one may
     * fetch the user's snippets over the network first, and waiting on a request that
     * may never finish is not something a chat can afford.
     */
    let llmProvidersRestored = false;
    let waitingForLlmProviders = [];
    /*
     * Whether a page has since told us what the snippets say -- see `updateSettings`,
     * which every page load reaches. What it registers is by definition newer than
     * what is on disk: a read is answered from the state it was ISSUED in, so a get
     * made at boot carries the value from BEFORE the set that same page load
     * persisted. Restoring on top of that would put the previous model or the
     * previous credentials back, and the request that woke this worker -- dispatched
     * as soon as the read lands -- would be the one to use them.
     */
    let llmProvidersFromSnippets = false;
    /*
     * Releasing the queue is what a waiting request depends on: the frontend books the
     * shared `llmResponse` handler for the duration of one, and a request that never
     * completes silently disables every LLM feature in that frame until a reload. That
     * holds for the failing read too, hence the `catch` below -- a chrome API throws
     * synchronously once the extension context has been invalidated, and a request
     * answered from an empty registry at least says something.
     *
     * There is deliberately no timer behind it. A read that is accepted and then never
     * answered means this worker was suspended, and a timer would have been suspended
     * with it; the storage callback is the only thing that can report on a read.
     */
    function llmProvidersReady() {
        llmProvidersRestored = true;
        const waiting = waitingForLlmProviders;
        waitingForLlmProviders = [];
        waiting.forEach((cb) => cb());
    }
    function whenLlmProvidersReady(cb) {
        if (llmProvidersRestored) {
            cb();
        } else {
            waitingForLlmProviders.push(cb);
        }
    }
    try {
        chrome.storage.local.get({ _llmProviderConfig: {} }, function(stored) {
            // `stored` is undefined when the read failed rather than came back empty
            // (chrome.runtime.lastError is set for the length of this callback); the
            // point is to reach llmProvidersReady() either way, since a throw in here
            // leaves whatever is queued waiting forever
            if (!llmProvidersFromSnippets) {
                _registerLlmProviders(stored && stored._llmProviderConfig);
            }
            llmProvidersReady();
        });
    } catch (e) {
        llmProvidersReady();
    }

    function removeTab(tabId) {
        delete tabActivated[tabId];
        delete tabMessages[tabId];
        delete tabURLs[tabId];
        delete tabIconStatus[tabId];
        tabHistory = tabHistory.filter(function(e) {
            return e !== tabId;
        });
        if (_queueURLs.length) {
            chrome.tabs.create({
                active: false,
                url: _queueURLs.shift()
            });
        }

        _updateTabIndices();
    }
    chrome.tabs.onRemoved.addListener(removeTab);
    function _setScrollPos_bg(tabId) {
        if (tabMessages.hasOwnProperty(tabId)) {
            const message = tabMessages[tabId];
            sendTabMessage(tabId, 0, {
                subject: "setScrollPos",
                scrollLeft: message.scrollLeft,
                scrollTop: message.scrollTop
            });
            delete tabMessages[tabId];
        }
    }

    function sendTabMessage(tabId, frameId, message) {
        if (browser.hasContentScript && !browser.hasContentScript(tabId)) {
            return;
        }
        const opts = (frameId === -1) ? undefined : {frameId: frameId};
        // use catch to suppress Uncaught (in promise) Error on sending message to unsupported tabs like chrome://
        const p = (globalThis.browser || chrome).tabs.sendMessage(tabId, message, opts);
        if (p) {
            p.catch((e) => {});
        }
    }
    var _lastActiveTabId = null;
    function _tabActivated(tabId) {
        if (_lastActiveTabId !== tabId) {
            if (_lastActiveTabId !== null) {
                sendTabMessage(_lastActiveTabId, 0, {
                    subject: 'tabDeactivated'
                });
            }
            sendTabMessage(tabId, 0, {
                subject: 'tabActivated'
            });
            _lastActiveTabId = tabId;
        }
    }
    chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
        if (changeInfo.status === "complete") {
            if (tab.active) {
                _tabActivated(tabId);
            }
        }
        if (browser.detectTabTitleChange && changeInfo.title) {
            sendTabMessage(tabId, 0, {
                subject: 'titleChanged',
                changeInfo
            });
        }
    });
    chrome.windows.onFocusChanged.addListener(function(w) {
        getActiveTab(function(tab) {
            _tabActivated(tab.id);
        });
    });

    chrome.tabs.onCreated.addListener(function(tab) {
        _updateTabIndices();
    });
    chrome.tabs.onMoved.addListener(function() {
        _updateTabIndices();
    });
    chrome.tabs.onActivated.addListener(function(activeInfo) {
        if (!historyTabAction && activeInfo.tabId != tabHistory[tabHistory.length - 1]) {
            if (tabHistory.length > 10) {
                tabHistory.shift();
            }
            if (tabHistoryIndex != tabHistory.length - 1) {
                tabHistory.splice(tabHistoryIndex + 1, tabHistory.length - 1);
            }
            tabHistory.push(activeInfo.tabId);
            tabHistoryIndex = tabHistory.length - 1;
        }
        tabActivated[activeInfo.tabId] = new Date().getTime();
        _tabActivated(activeInfo.tabId);
        historyTabAction = false;
        chromelikeNewTabPosition = 0;

        _updateTabIndices();
    });
    chrome.tabs.onDetached.addListener(function() {
        _updateTabIndices();
    });
    chrome.tabs.onAttached.addListener(function() {
        _updateTabIndices();
    });

    function getActiveTab(cb) {
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
            tabs.length > 0 && cb(tabs[0]);
        });
    }
    chrome.commands.onCommand.addListener(function(command) {
        switch (command) {
            case 'restartext':
                chrome.tabs.query({}, function(tabs) {
                    tabs.forEach(function(tab) {
                        chrome.tabs.reload(tab.id);
                    });
                    chrome.runtime.reload();
                });
                break;
            case 'previousTab':
            case 'nextTab':
                getActiveTab(function(tab) {
                    var index = (command === 'previousTab') ? tab.index - 1 : tab.index + 1;
                    chrome.tabs.query({ windowId: tab.windowId }, function(tabs) {
                        index = ((index % tabs.length) + tabs.length) % tabs.length;
                        chrome.tabs.update(tabs[index].id, { active: true });
                    });
                });
                break;
            case 'closeTab':
                getActiveTab(function(tab) {
                    chrome.tabs.remove(tab.id);
                });
                break;
            case 'proxyThis':
                getActiveTab(function(tab) {
                    var host = new URL(tab.url || tab.pendingUrl).host;
                    updateProxy({
                        host: host,
                        operation: "toggle"
                    }, function() {
                        chrome.tabs.reload(tab.id, {
                            bypassCache: true
                        });
                    });
                });
                break;
            default:
                break;
        }
    });

    self.pendingPorts = [];
    function _response(message, sendResponse, result) {
        var idx = self.pendingPorts.indexOf(message);
        if (idx !== -1) {
            self.pendingPorts.splice(idx, 1);
        }
        sendResponse(result);
    }
    function handleMessage(_message, _sender, _sendResponse) {
        if (self.hasOwnProperty(_message.action)) {
            var result = self[_message.action](_message, _sender, _sendResponse);
            if (_message.needResponse) {
                if (result) {
                    _sendResponse(result);
                    _message.needResponse = false;
                } else {
                    self.pendingPorts.push(_message);
                    // An asynchronous response will be sent using sendResponse later.
                }
                return _message.needResponse;
            }
        } else {
            console.log("[unexpected runtime message] " + JSON.stringify(_message));
        }
    }
    chrome.runtime.onMessage.addListener(handleMessage);
    if (isMV3) {
        chrome.runtime.onUserScriptMessage.addListener((m, s, r) => {
            m.fromUserScript = true;
            // Returned, so that an action answering later (getChannelScope asks the
            // sender's frame, request waits on the network) still has an open
            // channel to answer on.
            return handleMessage(m, s, r);
        });
        chrome.runtime.onInstalled.addListener((e) => {
            chrome.userScripts.configureWorld({
                csp: 'script-src \'self\' \'unsafe-eval\'',
                messaging: true
            });
        });
    }

    function _updateSettings(diffSettings, afterSet) {
        diffSettings.savedAt = new Date().getTime();
        _save(chrome.storage.local, diffSettings, function() {
            _save(chrome.storage.sync, diffSettings, function() {
                if (chrome.runtime.lastError) {
                    var error = chrome.runtime.lastError.message;
                }
            });
            if (afterSet) {
                afterSet();
            }
        });
    }

    function _broadcastSettings(data) {
        chrome.tabs.query({}, function(tabs) {
            tabs.forEach(function(tab) {
                sendTabMessage(tab.id, -1, {
                    subject: 'settingsUpdated',
                    settings: data
                });
            });
        });
    }

    function _updateAndPostSettings(diffSettings, afterSet) {
        _broadcastSettings(diffSettings);
        _updateSettings(diffSettings, afterSet);
    }

    function _updateTabIndices() {
        if (conf.showTabIndices) {
            chrome.tabs.query({currentWindow: true}, function(tabs) {
                tabs.forEach(function(tab) {
                    sendTabMessage(tab.id, 0, {
                        subject: "tabIndexChange",
                        index: tab.index + 1
                    });
                });
            });
        }
    }

    function getSenderUrl(sender) {
        // use the tab's url if sender is a frame with blank url.
        return (sender.frameId !== 0 && sender.url === "about:blank") ? sender.tab.url : sender.url;
    }
    function _getState(set, url, blocklistPattern, lurkingPattern) {
        if (set.blocklist['.*']) {
            return "disabled";
        }
        if (url) {
            if (set.blocklist[url.origin]) {
                return "disabled";
            }
            if (blocklistPattern) {
                blocklistPattern = new RegExp(blocklistPattern.source, blocklistPattern.flags);
                if (blocklistPattern.test(url.href)) {
                    return "disabled";
                }
            }
            if (lurkingPattern) {
                lurkingPattern = new RegExp(lurkingPattern.source, lurkingPattern.flags);
                if (lurkingPattern.test(url.href)) {
                    return "lurking";
                }
            }
        }
        return "enabled";
    }
    self.toggleBlocklist = function(message, sender, sendResponse) {
        loadSettings('blocklist', function(data) {
            var origin = ".*";
            var senderOrigin = sender.origin || new URL(getSenderUrl(sender)).origin;
            if (chrome.runtime.getURL("/").toLowerCase().indexOf(senderOrigin.toLowerCase()) !== 0 && senderOrigin !== "null") {
                origin = senderOrigin;
            }
            if (data.blocklist.hasOwnProperty(origin)) {
                delete data.blocklist[origin];
            } else {
                data.blocklist[origin] = 1;
            }
            _updateAndPostSettings({blocklist: data.blocklist}, function() {
                sendResponse({
                    state: _getState(data, sender.tab ? new URL(getSenderUrl(sender)) : null, message.blocklistPattern, message.lurkingPattern),
                    blocklist: data.blocklist,
                    url: origin
                });
            });
        });
    };
    self.toggleMouseQuery = function(message, sender, sendResponse) {
        loadSettings('mouseSelectToQuery', function(data) {
            if (sender.tab && sender.tab.url.indexOf(chrome.runtime.getURL("/")) !== 0) {
                var mouseSelectToQuery = data.mouseSelectToQuery || [];
                var idx = mouseSelectToQuery.indexOf(message.origin);
                if (idx === -1) {
                    mouseSelectToQuery.push(message.origin);
                } else {
                    mouseSelectToQuery.splice(idx, 1);
                }
                _updateAndPostSettings({mouseSelectToQuery: mouseSelectToQuery});
            }
        });
    };
    self.getState = function(message, sender, sendResponse) {
        loadSettings(['blocklist', 'noPdfViewer', 'proxyMode', 'proxy'], function(data) {
            if (sender.tab) {
                _response(message, sendResponse, {
                    // Where chrome.mimeHandler exists Chrome routes PDFs to the
                    // viewer itself, so a PDF a content script sees is one the user
                    // turned the viewer off for: redirecting it would undo ;s.
                    noPdfViewer: chrome.mimeHandler ? true : data.noPdfViewer,
                    proxyMode: data.proxyMode,
                    proxy: data.proxy,
                    state: _getState(data, new URL(getSenderUrl(sender)), message.blocklistPattern, message.lurkingPattern)
                });
            }
        });
    };
    /*
     * Whether PDFs open in pages/pdf_viewer.html. On Chrome 151+ that is Chrome's
     * own per-type handler option, since Chrome does the routing and nothing else
     * can be right about it; below that it is the noPdfViewer setting that
     * content.js redirects by.
     */
    self.getPdfViewer = function(message, sender, sendResponse) {
        if (chrome.mimeHandler) {
            chrome.mimeHandler.getMimeHandlerOptions("application/pdf").then(
                (options) => _response(message, sendResponse, {enabled: options.enabled !== false}),
                (err) => _response(message, sendResponse, {error: err && err.message ? err.message : String(err)})
            );
        } else {
            loadSettings('noPdfViewer', function(data) {
                _response(message, sendResponse, {enabled: !data.noPdfViewer});
            });
        }
    };
    self.setPdfViewer = function(message, sender, sendResponse) {
        const enabled = !!message.enabled;
        if (chrome.mimeHandler) {
            chrome.mimeHandler.setMimeHandlerOptions("application/pdf", {enabled}).then(
                () => _response(message, sendResponse, {enabled}),
                (err) => _response(message, sendResponse, {error: err && err.message ? err.message : String(err)})
            );
        } else {
            _updateAndPostSettings({noPdfViewer: !enabled}, () => {
                _response(message, sendResponse, {enabled});
            });
        }
    };

    self.addVIMark = function(message, sender, sendResponse) {
        loadSettings('marks', function(data) {
            extendObject(data.marks, message.mark);
            _updateAndPostSettings({marks: data.marks});
        });
    };
    self.jumpVIMark = function(message, sender, sendResponse) {
        loadSettings("marks", function(data) {
            var marks = data.marks;
            if (marks.hasOwnProperty(message.mark)) {
                var markInfo = marks[message.mark];
                chrome.tabs.query({}, function(tabs) {
                    tabs = tabs.filter(function(t) {
                        return t.url === markInfo.url;
                    });

                    if (tabs.length === 0) {
                        markInfo.tab = {
                            tabbed: true,
                            active: true
                        };
                        self.openLink(markInfo, sender, sendResponse);
                    } else {
                        if (markInfo.scrollLeft || markInfo.scrollTop) {
                            tabMessages[tabs[0].id] = {
                                scrollLeft: markInfo.scrollLeft,
                                scrollTop: markInfo.scrollTop
                            };
                        }
                        if (tabs[0].id === sender.tab.id) {
                            _setScrollPos_bg(tabs[0].id);
                        } else {
                            chrome.tabs.update(tabs[0].id, {
                                active: true
                            });
                        }
                    }
                });
            }
        });
    };

    function appendNonce(url) {
        if (/https?:\/\//.test(url)) {
            url = url.replace(/\?$/, "");
            let u = new URL(url);
            let con = u.search ? "&" : "?";
            url = `${url}${con}nonce=${new Date().getTime()}`;
        }
        return url;
    }

    // Reads the snippets `localPath` points at, from the native app's file or from a
    // URL. onException always gets a string, because it travels over sendMessage,
    // which turns an Error into an empty object.
    function readSnippets(localPath, onReady, onException) {
        if (localPath === _common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_LOCAL_PATH) {
            readNativeSettings(onReady, onException);
        } else {
            request(appendNonce(localPath), onReady, undefined, undefined, function(exp) {
                onException(exp && exp.message ? exp.message : String(exp));
            });
        }
    }

    function _loadSettingsFromUrl(url, cb) {
        readSnippets(url, function(resp) {
            _updateAndPostSettings({localPath: url, snippets: resp});
            registerUserScript(resp, () => {
                cb({status: "Succeeded", snippets: resp});
            });
        }, function (reason) {
            cb({status: "Failed", error: reason});
        });
    };

    self.resetSettings = function(message, sender, sendResponse) {
        chrome.storage.local.clear();
        chrome.storage.sync.clear();
        loadSettings(null, function(data) {
            browser._applyProxySettings(data);
            _response(message, sendResponse, {
                settings: data
            });
            _broadcastSettings(data);
        });
    };
    self.loadSettingsFromUrl = function(message, sender, sendResponse) {
        _loadSettingsFromUrl(message.url, function(status) {
            _response(message, sendResponse, status);
        });
    };
    /*
     * The tabs worth listing, filtered by the caller's query.
     *
     * A tab whose navigation has not committed yet reports no `url` at all -- its
     * destination is in `pendingUrl` -- and it is dropped by default, because a list
     * a person picks a tab from has nothing to show for it.
     *
     * `includeLoading` keeps it, for a caller that is looking for precisely the tab
     * that was opened a moment ago rather than choosing among the ones already there:
     * the LLM chat identifies the tab its `open_url` created by that tab being NEW to
     * the list, so while it cannot be seen the chat cannot put it in its tab group or
     * read it back either, and how long that lasts is decided by how fast the site
     * answers.
     *
     * Such a tab has no title and no `url` for a query to match, so the destination
     * stands in for both -- admitting it and then matching it on nothing would drop
     * every loading tab again the moment a caller passed a filter. The match itself
     * still goes through the shared `filterByTitleOrUrl`, on a projection of the
     * tabs, so the two cannot answer differently.
     */
    function _filterByTitleOrUrl(tabs, query, includeLoading) {
        tabs = tabs.filter(function(b) {
            return b.url || (includeLoading && b.pendingUrl);
        });
        if (!includeLoading) {
            return (0,_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.filterByTitleOrUrl)(tabs, query, false);
        }
        const matchable = tabs.map(function(b) {
            return {tab: b, title: b.title, url: b.url || b.pendingUrl};
        });
        return (0,_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.filterByTitleOrUrl)(matchable, query, false).map(function(m) {
            return m.tab;
        });
    }
    self.getRecentlyClosed = function(message, sender, sendResponse) {
        chrome.sessions.getRecentlyClosed({}, function(sessions) {
            var tabs = [];
            for (var i = 0; i < sessions.length; i ++) {
                var s = sessions[i];
                if (s.hasOwnProperty('window')) {
                    tabs = tabs.concat(s.window.tabs);
                } else if (s.hasOwnProperty('tab')) {
                    tabs.push(s.tab);
                }
            }
            tabs = _filterByTitleOrUrl(tabs, message.query);
            _response(message, sendResponse, {
                urls: tabs
            });
        });
    };
    self.getTopSites = function(message, sender, sendResponse) {
        if (chrome.topSites) {
            chrome.topSites.get(function(urls) {
                urls = _filterByTitleOrUrl(urls, message.query);
                _response(message, sendResponse, {
                    urls: urls
                });
            });
        } else {
            _response(message, sendResponse, {
                urls: []
            });
        }
    };


    function _getHistory(text, maxResults, cb, sortByMostUsed) {
        browser.getLatestHistoryItem(text, maxResults, (items) => {
            if (sortByMostUsed) {
                items = items.sort(function(a, b) {
                    return b.visitCount - a.visitCount;
                });
            }
            cb(items);
        });
    }
    self.getAllURLs = function(message, sender, sendResponse) {
        chrome.bookmarks.search(message.query || {}, function(bmItems) {
            var urls = bmItems,
                requestCount = message.maxResults || 100;
            var maxResults = requestCount - urls.length;
            if (maxResults > 0) {
                _getHistory(message.query || "", maxResults,  function(historyItems) {
                    urls = urls.concat(historyItems);
                    _response(message, sendResponse, {
                        urls: urls
                    });
                }, true);
            } else {
                _response(message, sendResponse, {
                    urls: urls.slice(0, requestCount)
                });
            }
        });
    };
    self.getTabs = function(message, sender, sendResponse) {
        var tab = sender.tab;
        var queryInfo = message.queryInfo || {};
        chrome.tabs.query(queryInfo, function(tabs) {
            tabs = _filterByTitleOrUrl(tabs, message.filter, message.includeLoading);
            if (tabs.length > message.tabsThreshold && conf.tabsMRUOrder) {
                // only remove current tab when tabsMRUOrder is enabled.
                tabs = tabs.filter(function(b) {
                    return b.id !== tab.id;
                });
                tabs.sort(function(x, y) {
                    // Shift tabs without "last access" data to the end
                    var a = x.lastAccessed || tabActivated[x.id];
                    var b = y.lastAccessed || tabActivated[y.id];

                    if (!isFinite(a) && !isFinite(b)) {
                        return 0;
                    }

                    if (!isFinite(a)) {
                        return 1;
                    }

                    if (!isFinite(b)) {
                        return -1;
                    }

                    return b - a;
                });
            }
            _response(message, sendResponse, {
                tabs: tabs
            });
        });
    };
    /*
     * Group tabs, by default the sender's own. `tabIds` names others instead, for
     * a caller that grouped what it listed rather than where it sits -- the LLM
     * chat's `group_tabs`, which is also why this answers with the group it made:
     * a tool that reports "done" without reading back what happened is a tool the
     * model can claim success for on nothing.
     *
     * `chrome.tabGroups` is absent on some browsers (see getTabGroups below), and
     * a group cannot span windows, so both are reported rather than thrown -- a
     * throw in the background reaches a caller as a timeout it cannot act on.
     */
    self.createTabGroup = function(message, sender, sendResponse) {
        if (!chrome.tabGroups) {
            _response(message, sendResponse, {
                error: "tab groups are not supported by this browser"
            });
            return;
        }
        const tabIds = Array.isArray(message.tabIds) && message.tabIds.length > 0
            ? message.tabIds
            : [sender.tab.id];
        chrome.tabs.group({tabIds: tabIds, groupId: message.groupId}, function(groupId) {
            if (chrome.runtime.lastError || groupId === undefined) {
                _response(message, sendResponse, {
                    error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "no group was created"
                });
                return;
            }
            const done = () => _response(message, sendResponse, {
                groupId: groupId,
                tabIds: tabIds
            });
            if (message.title || message.color) {
                chrome.tabGroups.update(groupId, {
                    title: message.title,
                    color: message.color
                }, done);
            } else {
                done();
            }
        });
    };
    self.ungroupTab = function(message, sender, sendResponse) {
        chrome.tabs.ungroup([sender.tab.id]);
    };
    self.collapseGroup = function(message, sender, sendResponse) {
        chrome.tabGroups.update(message.groupId, {collapsed: message.collapsed});
    };
    self.getTabGroups = function(message, sender, sendResponse) {
        chrome.tabGroups.query({}, function(groups) {
            let activeGroup = -1;
            // retrieve all tabs of each group
            chrome.tabs.query({}, function(tabs) {
                const tabsInGroup = {};
                tabs.forEach(function(tab) {
                    if (tab.groupId && tab.groupId !== (chrome.tabGroups?.TAB_GROUP_ID_NONE ?? -1)) {
                        if (!tabsInGroup[tab.groupId]) {
                            tabsInGroup[tab.groupId] = [];
                        }
                        if (tab.id === sender.tab.id) {
                            activeGroup = tab.groupId;
                        }
                        tabsInGroup[tab.groupId].push({
                            id: tab.id,
                            title: tab.title,
                            url: tab.url,
                            favIconUrl: tab.favIconUrl,
                            active: tab.active,
                            index: tab.index
                        });
                    }
                });

                groups = groups.filter((g) => !g.hermit);
                groups.forEach(function(group) {
                    group.tabs = tabsInGroup[group.id] || [];
                    group.active = group.id === activeGroup;
                });

                _response(message, sendResponse, {
                    groups: groups
                });
            });
        });
    };
    self.togglePinTab = function(message, sender, sendResponse) {
        getActiveTab(function(tab) {
            return chrome.tabs.update(tab.id, {
                pinned: !tab.pinned
            });
        });
    };
    self.closeTabByIds = function(message, sender, sendResponse) {
        chrome.tabs.remove(message.tabIds);
    };
    function focusTab(windowId, tabId) {
        chrome.windows.update(windowId, {
            focused: true
        }, function() {
            chrome.tabs.update(tabId, {
                active: true
            });
        });
    }
    self.focusTab = function(message, sender, sendResponse) {
        if (message.windowId !== undefined && sender.tab.windowId !== message.windowId) {
            focusTab(message.windowId, message.tabId);
        } else {
            chrome.tabs.update(message.tabId, {
                active: true
            });
        }
    };
    self.focusTabByIndex = function(message, sender, sendResponse) {
        var queryInfo = message.queryInfo || {currentWindow: true};
        chrome.tabs.query(queryInfo, function(tabs) {
            if (message.repeats > 0 && message.repeats <= tabs.length) {
                chrome.tabs.update(tabs[message.repeats - 1].id, {
                    active: true
                });
            }
        });
    };
    self.goToLastTab = function(message, sender, sendResponse) {
        if (tabHistory.length > 1) {
            var lastTab = tabHistory[tabHistory.length - 2];
            chrome.tabs.update(lastTab, {
                active: true
            });
        }
    };
    self.historyTab = function(message, sender, sendResponse) {
        if (tabHistory.length > 0) {
            historyTabAction = true;
            if (message.hasOwnProperty("index")) {
                tabHistoryIndex = (parseInt(message.index) + tabHistory.length) % tabHistory.length;
            } else {
                tabHistoryIndex += message.backward ? -1 : 1;
                if (tabHistoryIndex < 0) {
                    tabHistoryIndex = 0;
                } else if (tabHistoryIndex >= tabHistory.length) {
                    tabHistoryIndex = tabHistory.length - 1;
                }
            }
            const tabId = tabHistory[tabHistoryIndex];
            chrome.tabs.update(tabId, {
                active: true
            });
        }
    };
    // limit to between 0 and length
    function _fixTo(to, length) {
        if (to < 0) {
            to = 0;
        } else if (to >= length){
            to = length;
        }
        return to;
    }
    // round base ahead if repeats reaches length
    function _roundBase(base, repeats, length) {
        if (repeats > length - base) {
            base -= repeats - (length - base);
        }
        return base;
    }
    function _nextTab(tab, step) {
        if (tab) {
            chrome.tabs.query({
                windowId: tab.windowId
            }, function(tabs) {
                if (tab.index == 0 && step == -1) {
                    step = tabs.length -1 ;
                } else if (tab.index == tabs.length -1 && step == 1 ) {
                    step = 1 - tabs.length ;
                }
                var to = _fixTo(tab.index + step, tabs.length - 1);
                chrome.tabs.update(tabs[to].id, {
                    active: true
                });
            });
        } else {
            getActiveTab(function(t) {
                _nextTab(t, step);
            });
        }
    }
    self.nextTab = function(message, sender, sendResponse) {
        _nextTab(sender.tab, message.repeats);
    };
    self.previousTab = function(message, sender, sendResponse) {
        _nextTab(sender.tab, -message.repeats);
    };
    function _roundRepeatTabs(tab, repeats, operation) {
        if (tab) {
            chrome.tabs.query({
                windowId: tab.windowId
            }, function(tabs) {
                var tabIds = tabs.map(function(e) {
                    return e.id;
                });
                repeats = _fixTo(repeats, tabs.length);
                var base = _roundBase(tab.index, repeats, tabs.length);
                operation(tabIds.slice(base, base + repeats));
            });
        } else {
            getActiveTab(function(t) {
                _roundRepeatTabs(t, repeats, operation);
            });
        }
    }
    self.reloadTab = function(message, sender, sendResponse) {
        _roundRepeatTabs(sender.tab, message.repeats, function(tabIds) {
            tabIds.forEach(function(tabId) {
                chrome.tabs.reload(tabId, {
                    bypassCache: message.nocache
                });
            });
        });
    };
    self.closeTab = function(message, sender, sendResponse) {
        _roundRepeatTabs(sender.tab, message.repeats, function(tabIds) {
            chrome.tabs.remove(tabIds, function() {
                if ( conf.focusAfterClosed === "left" ) {
                    _nextTab(sender.tab, -1);
                } else if ( conf.focusAfterClosed === "last" ) {
                    self.historyTab({backward: true});
                }
            });
        });
    };

    function _closeTab(s, n) {
        chrome.tabs.query({currentWindow: true}, function(tabs) {
            tabs = tabs.map(function(e) { return e.id; });
            chrome.tabs.remove(tabs.slice(s.tab.index + (n < 0 ? n : 1),
                                          s.tab.index + (n < 0 ? 0 : 1 + n)));
        });
    };

    self.closeTabLeft  = function(message, sender, senderResponse) { _closeTab(sender, -message.repeats);};
    self.closeTabRight = function(message, sender, senderResponse) { _closeTab(sender, message.repeats); };
    self.closeTabsToLeft = function(message, sender, senderResponse) { _closeTab(sender, -sender.tab.index); };
    self.closeTabsToRight = function(message, sender, senderResponse) {
        chrome.tabs.query({currentWindow: true},
                          function(tabs) { _closeTab(sender, tabs.length - sender.tab.index); });
    };
    self.tabOnly = function(message, sender, sendResponse) {
        chrome.tabs.query({currentWindow: true}, function(tabs) {
            tabs = tabs.filter(function(t) {
                return t.id != sender.tab.id && !t.pinned;
            }).map(function(t) { return t.id });
            chrome.tabs.remove(tabs);
        });
    };

    self.closeAudibleTab = function(message, sender, sendResponse) {
        chrome.tabs.query({audible: true}, function(tabs) {
            if (tabs) {
                chrome.tabs.remove(tabs[0].id)
            }
        });
    };
    self.muteTab = function(message, sender, sendResponse) {
        var tab = sender.tab;
        chrome.tabs.update(tab.id, {
            muted: ! tab.mutedInfo.muted
        });
    };
    self.openLast = function(message, sender, sendResponse) {
        if (browser.name === "Safari") {
            chrome.runtime.sendNativeMessage(_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_HOST_NAME, {command: "reopenLastTab"}, function(response) {
                _response(message, sendResponse, response);
            });
        } else {
            chrome.sessions.restore();
        }
    };
    self.duplicateTab = function(message, sender, sendResponse) {
        chrome.tabs.duplicate(sender.tab.id, function() {
            if (message.active === false) {
                chrome.tabs.update(sender.tab.id, { active: true });
            }
        });
    };
    let previousWindowChoice = -1;
    self.getWindows = function (message, sender, sendResponse) {
        chrome.tabs.query({currentWindow: false}, function(tabs) {
            const windows = {};
            tabs.forEach(t => {
                const tabsInWindow = windows[t.windowId] || [];
                tabsInWindow.push({title: t.title, url: t.url});
                windows[t.windowId] = tabsInWindow;
            });
            _response(message, sendResponse, {
                windows: Object.keys(windows).map(w => {
                    return {
                        id: w,
                        tabs: windows[w],
                        isPreviousChoice: (parseInt(w) === previousWindowChoice)
                    };
                })
            });
        });
    };
    self.moveToWindow = function(message, sender, sendResponse) {
        if (message.windowId === -1) {
            chrome.windows.create({tabId: sender.tab.id});
        } else {
            chrome.tabs.move(sender.tab.id, {windowId: message.windowId, index: -1}, () => {
                focusTab(message.windowId, sender.tab.id);
            });
        }
        previousWindowChoice = message.windowId;
    };
    self.gatherWindows = function(message, sender, sendResponse) {
        const windowId = sender.tab.windowId;
        chrome.tabs.query({currentWindow: false}, function(tabs) {
            tabs.forEach(function(tab) {
                chrome.tabs.move(tab.id, {windowId, index: -1});
            });
        });
    };
    self.gatherTabs = function(message, sender, sendResponse) {
        const windowId = sender.tab.windowId;
        message.tabs.forEach(function(tab) {
            chrome.tabs.move(tab.id, {windowId, index: -1});
        });
    };
    self.getBookmarkFolders = function(message, sender, sendResponse) {
        chrome.bookmarks.getTree(function(tree) {
            bookmarkFolders = [];
            getFolders(tree[0], "");
            _response(message, sendResponse, {
                folders: bookmarkFolders
            });
        });
    };
    self.createBookmark = function(message, sender, sendResponse) {
        removeBookmark(message.page.url, function() {
            createBookmark(message.page, function(ret) {
                _response(message, sendResponse, {
                    bookmark: ret
                });
            });
        });
    };
    function filterBookmarksByQuery(bookmarks, query, caseSensitive) {
        return bookmarks.filter(function(b) {
            var title = b.title, url = b.url;
            if (!caseSensitive) {
                title = title.toLowerCase();
                url = url && url.toLowerCase();
                query = query.toLowerCase();
            }
            return title.indexOf(query) !== -1 || (url && url.indexOf(query) !== -1);
        });
    }
    self.getBookmarks = function(message, sender, sendResponse) {
        if (message.parentId) {
            chrome.bookmarks.getSubTree(message.parentId, function(tree) {
                var bookmarks = tree[0].children;
                if (message.query && message.query.length) {
                    bookmarks = filterBookmarksByQuery(bookmarks, message.query, message.caseSensitive);
                }
                _response(message, sendResponse, {
                    bookmarks: bookmarks
                });
            });
        } else {
            if (message.query && message.query.length) {
                chrome.bookmarks.search(message.query, function(tree) {
                    _response(message, sendResponse, {
                        bookmarks: filterBookmarksByQuery(tree, message.query, message.caseSensitive)
                    });
                });
            } else {
                chrome.bookmarks.getTree(function(tree) {
                    _response(message, sendResponse, {
                        bookmarks: tree[0].children
                    });
                });
            }
        }
    };
    self.getHistory = function(message, sender, sendResponse) {
        _getHistory(message.query || "", message.maxResults || 100, function(tree) {
            _response(message, sendResponse, {
                history: tree
            });
        }, message.sortByMostUsed);
    };
    self.addHistories = function(message, sender, sendResponse) {
        message.history.forEach(h => {
            chrome.history.addUrl({url: h});
        });
    };
    function normalizeURL(url) {
        if (!/^view-source:|^javascript:/.test(url) && /^(?:https?:\/\/)?(?:[^@\/\n]+@)?(?:www\.)?([^:\/\n]+)/im.test(url)) {
            if (/^[\w-]+?:/i.test(url)) {
                url = url;
            } else {
                url = "http://" + url;
            }
        }
        return url;
    }

    function openUrlInNewTab(currentTab, url, message) {
        var newTabPosition;
        if (currentTab) {
            switch (conf.newTabPosition) {
                case 'left':
                    newTabPosition = currentTab.index;
                    break;
                case 'right':
                    newTabPosition = currentTab.index + 1;
                    break;
                case 'first':
                    newTabPosition = 0;
                    break;
                case 'last':
                    break;
                default:
                    newTabPosition = currentTab.index + 1 + chromelikeNewTabPosition;
                    chromelikeNewTabPosition++;
                    break;
            }
        }
        var createProperties = {
            url: url,
            active: message.tab.active,
            index: newTabPosition,
            pinned: message.tab.pinned,
            openerTabId: currentTab.id
        };
        if (message.tab.cookieStoreId) {
            createProperties.cookieStoreId = message.tab.cookieStoreId;
        }
        chrome.tabs.create(createProperties, function(tab) {
            if (message.scrollLeft || message.scrollTop) {
                tabMessages[tab.id] = {
                    scrollLeft: message.scrollLeft,
                    scrollTop: message.scrollTop
                };
            }
        });
    }

    self.openLink = function(message, sender, sendResponse) {
        var url = normalizeURL(message.url);
        if (url.startsWith("javascript:")) {
            sendTabMessage(sender.tab.id, 0, {
                subject: "showBanner",
                message: "JavaScript URLs are not allowed in such operation."
            });
        } else {
            if (message.tab.cookieStoreId) {
                if (browser.name !== "Firefox") {
                    delete message.tab.cookieStoreId;
                } else if (sender.tab && sender.tab.cookieStoreId === message.tab.cookieStoreId) {
                    delete message.tab.cookieStoreId;
                }
            }
            if (message.tab.cookieStoreId) {
                openUrlInNewTab(sender.tab, url, message);
            } else if (message.tab.tabbed) {
                if (sender.frameId !== 0 && chrome.runtime.getURL("pages/frontend.html") === sender.url
                    || !sender.tab) {
                    // if current call was made from Omnibar, the sender.tab may be stale,
                    // as sender was bound when port was created.
                    getActiveTab(function(tab) {
                        openUrlInNewTab(tab, url, message);
                    });
                } else {
                    openUrlInNewTab(sender.tab, url, message);
                }
            } else {
                chrome.tabs.update({
                    url: url,
                    pinned: message.tab.pinned || sender.tab.pinned
                }, function(tab) {
                    if (message.scrollLeft || message.scrollTop) {
                        tabMessages[tab.id] = {
                            scrollLeft: message.scrollLeft,
                            scrollTop: message.scrollTop
                        };
                    }
                });
            }
        }
    };
    /*
     * Open a URL in a new tab SPLIT with the sender's, so the two sit side by side.
     *
     * A split holds exactly two tabs, and what a request from a tab that is ALREADY
     * half of one should do is left to the browser: the create goes through as it
     * stands and whatever comes back -- another split, a refusal -- is what the user
     * gets, rather than a rule enforced here that the browser is free to change.
     *
     * Which means every outcome has to be reported, and as a banner in the page the
     * hint was pressed in: this action answers nothing, because nothing in the page
     * waits on it, so an operation that quietly did nothing would be indistinguishable
     * from a mapping that is not there.
     *
     * No `index` is sent. The two halves of a split are adjacent by definition, so
     * where the new tab lands is the browser's to decide, unlike openLink's
     * newTabPosition.
     */
    self.openSplitView = function(message, sender, sendResponse) {
        // Without a tab there is neither anything to split with nor anywhere to say so.
        if (!sender.tab) {
            return;
        }
        const complain = (text) => sendTabMessage(sender.tab.id, 0, {
            subject: "showBanner",
            message: text
        });
        if (!isSplitViewAvailable()) {
            complain("Split view is not supported by this browser.");
            return;
        }
        const url = normalizeURL(message.url || "");
        if (url.startsWith("javascript:")) {
            complain("JavaScript URLs are not allowed in such operation.");
            return;
        }
        try {
            chrome.tabs.create({
                url: url,
                active: message.active,
                openerTabId: sender.tab.id,
                splitWithTabId: sender.tab.id
            }, function() {
                if (chrome.runtime.lastError) {
                    complain(`Could not open a split view: ${chrome.runtime.lastError.message}`);
                }
            });
        } catch (e) {
            // A createProperties field the browser does not know THROWS rather than
            // being ignored, so a browser with tabs.createSplit but no splitWithTabId
            // arrives here instead of in the callback.
            complain(`Could not open a split view: ${e.message}`);
        }
    };
    /*
     * Put an OPEN tab in a split view beside the sender's: Alt-Enter on a tab result
     * in the omnibar.
     *
     * tabs.createSplit pairs two existing tabs, but only adjacent ones in the same
     * window with the same pinned state and group, neither of them already split. So
     * the tab is brought into that state first: out of its own split, pinned like the
     * sender's, moved next to it and into its group. Whether the SENDER may be split
     * again is the browser's to say, as in openSplitView, and every failure is a
     * banner for the same reason.
     */
    self.splitWithTab = function(message, sender, sendResponse) {
        if (!sender.tab) {
            return;
        }
        const complain = (text) => sendTabMessage(sender.tab.id, 0, {
            subject: "showBanner",
            message: text
        });
        if (typeof message.tabId !== "number") {
            return;
        }
        if (message.tabId === sender.tab.id) {
            complain("This is already the current tab.");
            return;
        }
        if (!isSplitViewAvailable()) {
            complain("Split view is not supported by this browser.");
            return;
        }
        splitWithExistingTab(sender.tab.id, message.tabId, !!message.active).catch((e) => {
            complain(`Could not open a split view: ${e.message}`);
        });
    };
    // A chrome.* call made through its callback, as a promise that rejects on lastError.
    function chromeCall(fn) {
        return new Promise((resolve, reject) => {
            fn((result) => {
                const err = chrome.runtime.lastError;
                err ? reject(new Error(err.message)) : resolve(result);
            });
        });
    }
    async function splitWithExistingTab(baseId, tabId, active) {
        const getTab = (id) => chromeCall((cb) => chrome.tabs.get(id, cb));
        // -1 is both tabs.SPLIT_VIEW_ID_NONE and tabGroups.TAB_GROUP_ID_NONE.
        const none = (id) => id === undefined || id === -1;
        let base = await getTab(baseId);
        let target = await getTab(tabId);
        if (!none(target.splitViewId)) {
            await chromeCall((cb) => chrome.tabs.unsplit(target.splitViewId, cb));
        }
        if (target.pinned !== base.pinned) {
            await chromeCall((cb) => chrome.tabs.update(tabId, {pinned: base.pinned}, cb));
        }
        // Unsplitting and pinning can move tabs, so positions are read afresh.
        base = await getTab(baseId);
        target = await getTab(tabId);
        const sameWindow = target.windowId === base.windowId;
        if (!sameWindow || Math.abs(target.index - base.index) !== 1) {
            // A moved tab ends up AT the index given, so one left of the sender's
            // lands right of it at the sender's own index.
            const leftOfBase = sameWindow && target.index < base.index;
            await chromeCall((cb) => chrome.tabs.move(tabId, {
                windowId: base.windowId,
                index: leftOfBase ? base.index : base.index + 1
            }, cb));
            base = await getTab(baseId);
            target = await getTab(tabId);
        }
        if (target.groupId !== base.groupId) {
            if (none(base.groupId)) {
                await chromeCall((cb) => chrome.tabs.ungroup(tabId, cb));
            } else {
                await chromeCall((cb) => chrome.tabs.group({groupId: base.groupId, tabIds: tabId}, cb));
            }
        }
        await chromeCall((cb) => chrome.tabs.createSplit([baseId, tabId], cb));
        if (active) {
            await chromeCall((cb) => chrome.tabs.update(tabId, {active: true}, cb));
        }
    }
    /*
     * Point ONE named tab at a URL, leaving the focus where it is.
     *
     * `openLink` navigates the tab the caller sits in, or opens a new one; only the
     * background can address a tab it does not live in, so this is the way to
     * navigate a tab by id -- for the LLM chat's `open_url` when it reuses a tab it
     * opened and has already read, instead of leaving one behind per URL.
     *
     * Focus is deliberately untouched: the chat runs in an iframe of the tab the
     * user is on, and activating another tab detaches the frontend mid-answer.
     *
     * The tab is answered back as the browser reports it, because the caller has to
     * be able to say what happened rather than assume it, and every failure -- a
     * closed tab, a URL the browser refuses -- comes back as `error`: a throw here
     * would reach the caller as a timeout it cannot act on. Only http(s) is
     * accepted, so this cannot be turned into a way to run a `javascript:` URL in
     * someone else's tab.
     */
    self.navigateTab = function(message, sender, sendResponse) {
        const tabId = message.tabId;
        const url = normalizeURL(message.url || "");
        if (!Number.isInteger(tabId)) {
            _response(message, sendResponse, {
                error: "no tab id was given"
            });
            return;
        }
        if (!/^https?:\/\//i.test(url)) {
            _response(message, sendResponse, {
                error: `${message.url} is not an http(s) URL`
            });
            return;
        }
        try {
            chrome.tabs.update(tabId, {url: url}, function(tab) {
                if (chrome.runtime.lastError || !tab) {
                    _response(message, sendResponse, {
                        error: chrome.runtime.lastError ? chrome.runtime.lastError.message : "the tab did not answer"
                    });
                } else {
                    _response(message, sendResponse, {
                        tab: tab
                    });
                }
            });
        } catch (e) {
            _response(message, sendResponse, {
                error: e.message
            });
        }
    };
    self.viewSource = function(message, sender, sendResponse) {
        message.url = 'view-source:' + sender.tab.url;
        self.openLink(message, sender, sendResponse);
    };
    function registerUserScript(snippets, callback) {
        if (!isUserScriptsAvailable()) {
            callback && callback();
            return;
        }
        const userScriptId = "settingsSnippets";
        const invokeCallback = () => {
            if (chrome.runtime.lastError) {
                console.error("userScripts API error:", chrome.runtime.lastError);
            }
            callback && callback();
        };
        if (snippets) {
            chrome.userScripts.getScripts({ids:[userScriptId]}, (r) => {
                if (chrome.runtime.lastError) {
                    console.error("userScripts.getScripts error:", chrome.runtime.lastError);
                    callback && callback();
                    return;
                }
                const code = `import('./api.js').then((module) => {module.default("${chrome.runtime.getURL("/")}", (api, settings) => {${snippets}\n})});`;
                const registerSettingSnippets = () => {
                    chrome.userScripts.register([{
                        allFrames: true,
                        id: userScriptId,
                        matches: ['*://*/*', 'file:///*'],
                        js: [{code}],
                        runAt: "document_start"
                    }], invokeCallback);
                };
                if (r.length > 0) {
                    if (r[0].js[0].code !== code) {
                        chrome.userScripts.unregister({ids:[userScriptId]}, registerSettingSnippets);
                    } else {
                        callback && callback();
                    }
                } else {
                    registerSettingSnippets();
                }
            });
        } else {
            chrome.userScripts.getScripts({ids:[userScriptId]}, (r) => {
                if (chrome.runtime.lastError) {
                    console.error("userScripts.getScripts error:", chrome.runtime.lastError);
                    callback && callback();
                    return;
                }
                if (r.length > 0) {
                    chrome.userScripts.unregister({ids:[userScriptId]}, invokeCallback);
                } else {
                    callback && callback();
                }
            });
        }
    }

    function onFullSettingsRequested(data, callback) {
        data.isMV3 = isMV3;
        // `ready`, not `instance`: a pending connection may have no host behind it. A
        // boolean, because a content script receives a promise as a truthy empty
        // object.
        data.useNeovim = !!(browser.nvimServer && browser.nvimServer.ready);
        data.isUserScriptsAvailable = isUserScriptsAvailable();
        // Sent so a page can decide whether the split-view mapping exists at all,
        // which only the background can answer: a content script cannot see
        // chrome.tabs.
        data.isSplitViewAvailable = isSplitViewAvailable();
        if (isMV3) {
            data.showAdvanced = data.isUserScriptsAvailable && data.showAdvanced;
        }

        if (data.isUserScriptsAvailable && data.showAdvanced) {
            registerUserScript(data.snippets, callback);
        } else if (data.isUserScriptsAvailable) {
            registerUserScript(null, callback);
        } else {
            callback && callback();
        }
    }
    self.getSettings = function(message, sender, sendResponse) {
        var pf = loadSettings;
        if (message.key === "RAW") {
            pf = browser.loadRawSettings;
            message.key = "";
        }
        pf(message.key, function(data) {
            if (message.key === undefined) {
                onFullSettingsRequested(data);
            }

            _response(message, sendResponse, {
                settings: data
            });
        });
    };
    function isUserScriptsAvailable() {
        try {
            if (chrome.userScripts) {
                return true;
            }
        } catch {
            return false;
        }
        return false;
    }
    /*
     * Whether this browser can put two tabs side by side.
     *
     * Probed through `tabs.createSplit` even though openSplitView opens its tab with
     * `tabs.create`'s `splitWithTabId`: the same browser feature carries both, and an
     * optional createProperties field cannot be probed at all -- passing one the
     * browser does not know is itself what throws.
     */
    function isSplitViewAvailable() {
        return typeof chrome.tabs.createSplit === "function";
    }
    self.updateSettings = function(message, sender, sendResponse) {
        let error = "";
        if (message.scope === "snippets") {
            // For settings from snippets, don't broadcast the update
            // neither persist into storage
            for (var k in message.settings) {
                if (conf.hasOwnProperty(k)) {
                    conf[k] = message.settings[k];
                }
            }
            const llmConf = conf.llm;
            _registerLlmProviders(llmConf);
            // what a page just told us outranks the stored copy this process booted
            // with, whether or not that read has landed yet -- but only when the
            // snippets actually carried providers: snippets that carry none say
            // nothing about the ones stored earlier, which is why persisting reports
            // back rather than just happening.
            if (_persistLlmProviderConfig(llmConf)) {
                llmProvidersFromSnippets = true;
            }
            if (llmConf.bedrock
                && llmConf.bedrock.accessKeyId
                && llmConf.bedrock.secretAccessKey
                && llmConf.bedrock.model) {
                delete message.settings.llm.bedrock;
            }
            if (llmConf.custom) {
                delete message.settings.llm.custom;
            }
            return { error };
        } else {
            if (message.settings.showAdvanced && isMV3) {
                if (isUserScriptsAvailable()) {
                    chrome.userScripts.configureWorld({
                        csp: 'script-src \'self\' \'unsafe-eval\'',
                        messaging: true
                    });
                    _updateAndPostSettings(message.settings);
                    registerUserScript(message.settings.snippets, () => {
                        _response(message, sendResponse, { error });
                    });
                    return;
                } else {
                    error = "Advanced mode is only available when Developer mode is turned on from chrome://extensions/.";
                }
            } else {
                _updateAndPostSettings(message.settings);
            }
        }
        return { error };
    };
    self.updateInputHistory = function(message, sender, sendResponse) {
        let key = undefined, value;
        for (var k in message) {
            key = k + "History";
            value = message[k];
            break;
        }
        if (key) {
            loadSettings(key, function(data) {
                let curr = data[key] || [];
                let toUpdate = {};
                if (value.constructor.name === "Array") {
                    toUpdate[key] = value;
                    _updateAndPostSettings(toUpdate);
                } else if (value.trim().length && value !== ".") {
                    curr = curr.filter(function(c) {
                        return c.trim().length && c !== value && c !== ".";
                    });
                    curr.unshift(value);
                    if (curr.length > 50) {
                        curr.pop();
                    }
                    toUpdate[key] = curr;
                    _updateAndPostSettings(toUpdate);
                }
                _response(message, sendResponse, {
                    history: curr
                });
            });
        }
    };
    self.setSurfingkeysIcon = function(message, sender, sendResponse) {
        const tabId = sender.tab ? sender.tab.id : undefined;
        // Only touch the icon API when the per-tab state actually changed;
        // every page load reports the state again, most often the same one.
        if (tabId !== undefined && tabIconStatus[tabId] === message.status) {
            return;
        }
        let icon = "icons/48.png";
        if (message.status === "disabled") {
            icon = "icons/48-x.png";
        } else if (message.status === "lurking") {
            icon = "icons/48-l.png";
        }
        const browserAction = isMV3 ? chrome.action : chrome.browserAction;
        browserAction.setIcon({
            path: icon,
            tabId: tabId
        });
        if (tabId !== undefined) {
            tabIconStatus[tabId] = message.status;
        }
    };
    self.request = function(message, sender, sendResponse) {
        request(message.url, function(res) {
            _response(message, sendResponse, {
                text: res
            });
        }, message.headers, message.data, (e) => {
            _response(message, sendResponse, {
                error: e.toString()
            });
        });
    };
    /*
     * The text of ANOTHER tab, for the LLM chat's `read_tab` -- the counterpart of
     * `request` above: that one asks the network for a URL, this one asks the tab
     * the user already has open, so the page arrives as their browser rendered it,
     * after its scripts ran and with their session on it.
     *
     * Only the content script of that tab can read it, and only the background can
     * address a tab it does not live in, so this is the middle of that chain. Frame
     * 0 alone is asked: the answer must be the top document, not whichever iframe
     * replies first.
     *
     * The callback form of sendMessage rather than its promise, since `chrome` in
     * Firefox has no promises (see sendTabMessage), and every failure is answered as
     * an `error` string: a tab with no content script in it -- a browser page, the
     * PDF viewer, an unloaded tab -- rejects here, and the caller has to be able to
     * tell the model that instead of timing out.
     *
     * `self` says the caller asked for its own tab, which its own `read_page` serves
     * better; it is a hint, so a sender without a tab simply does not get it.
     */
    self.getTabMarkdown = function(message, sender, sendResponse) {
        const tabId = message.tabId;
        if (!Number.isInteger(tabId)) {
            _response(message, sendResponse, {
                error: "no tab id was given"
            });
            return;
        }
        const isSelf = !!(sender.tab && sender.tab.id === tabId);
        try {
            chrome.tabs.sendMessage(tabId, {
                subject: "getTabMarkdown"
            }, {frameId: 0}, function(res) {
                if (chrome.runtime.lastError) {
                    _response(message, sendResponse, {
                        error: chrome.runtime.lastError.message
                    });
                } else if (!res) {
                    _response(message, sendResponse, {
                        error: "the tab did not answer"
                    });
                } else {
                    _response(message, sendResponse, {
                        markdown: res.markdown || "",
                        error: res.error,
                        self: isSelf
                    });
                }
            });
        } catch (e) {
            _response(message, sendResponse, {
                error: e.message
            });
        }
    };
    self.requestImage = function(message, sender, sendResponse) {
        fetch(message.url, {
            method: "GET"
        }).then(res => {
            return res.blob()
        }).then(blob => {
            return createImageBitmap(blob)
        }).then(img => {
            const canvas = new OffscreenCanvas(img.width, img.height)
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0,0, canvas.width, canvas.height);
            canvas.convertToBlob().then(blob => {
                const fr = new FileReader();
                fr.onload = function(e) {
                    _response(message, sendResponse, {
                        text: e.target.result
                    });
                }
                fr.readAsDataURL(blob);
            });
        }).catch(exp => {
            _response(message, sendResponse, {
                text: ""
            });
        });
    };
    self.nextFrame = function(message, sender, sendResponse) {
        const tid = sender.tab.id;
        chrome.scripting.executeScript({
            target: {
                allFrames: true,
                tabId: tid,
            },
            func: () => {
                return typeof(getFrameId) === 'function' ? getFrameId() : 0;
            },
        }, function(framesInTab) {
            framesInTab = framesInTab.map((res) => {
                return res.result;
            }).filter((frameId) => {
                return frameId;
            });

            if (framesInTab.length > 0) {
                let i = 0;
                for (i = 0; i < framesInTab.length; i++) {
                    if (framesInTab[i] === message.frameId) {
                        break;
                    }
                }
                i = (i === framesInTab.length - 1) ? 0 : i + 1;
                sendTabMessage(tid, -1, {
                    subject: "focusFrame",
                    frameId: framesInTab[i]
                });
            }
        });
    };
    self.moveTab = function(message, sender, sendResponse) {
        chrome.tabs.query({
            windowId: sender.tab.windowId
        }, function(tabs) {
            var to = _fixTo(sender.tab.index + message.step * message.repeats, tabs.length);
            chrome.tabs.move(sender.tab.id, {
                index: to
            });
        });
    };
    const movingTabGroups = new Set();
    self.moveTabGroup = function({direction, edge}, {tab}) {
        if (!tab || !chrome.tabGroups?.move || (direction !== -1 && direction !== 1) ||
            movingTabGroups.has(tab.windowId)) {
            return;
        }
        const {id, windowId} = tab;
        const ungrouped = chrome.tabGroups.TAB_GROUP_ID_NONE;
        movingTabGroups.add(windowId);
        chromeCall((cb) => chrome.tabs.query({windowId}, cb)).then((tabs) => {
            tabs.sort((a, b) => a.index - b.index);
            const groupId = tabs.find((tab) => tab.id === id)?.groupId;
            if (groupId == null || groupId === ungrouped) {
                return;
            }

            let index;
            if (edge) {
                index = direction === -1 ? tabs.filter((tab) => tab.pinned).length : -1;
            } else {
                const group = tabs.filter((tab) => tab.groupId === groupId);
                const first = group[0].index;
                const last = group[group.length - 1].index;
                const isGrouped = (tab) => tab.groupId != null && tab.groupId !== ungrouped;
                const neighbor = direction === -1
                    ? tabs.slice(0, first).findLast(isGrouped)
                    : tabs.slice(last + 1).find(isGrouped);
                if (!neighbor) {
                    return;
                }
                const inNeighbor = (tab) => tab.groupId === neighbor.groupId;
                // Moving right removes the source tabs before the insertion point.
                index = direction === -1
                    ? tabs.find(inNeighbor).index
                    : tabs.findLast(inNeighbor).index + 1 - group.length;
            }
            return chromeCall((cb) => chrome.tabGroups.move(groupId, {index}, cb));
        }).catch((error) => {
            console.warn("Could not move tab group:", error);
        }).finally(() => {
            movingTabGroups.delete(windowId);
        });
    };
    function _quit() {
        chrome.windows.getAll({
            populate: false
        }, function(windows) {
            windows.forEach(function(w) {
                chrome.windows.remove(w.id);
            });
        });
    }
    self.quit = function(message, sender, sendResponse) {
        _quit();
    };
    self.createSession = function(message, sender, sendResponse) {
        loadSettings('sessions', function(data) {
            chrome.tabs.query({}, function(tabs) {
                var tabGroup = {};
                tabs.forEach(function(tab) {
                    if (tab && tab.index !== void 0) {
                        if (!tabGroup.hasOwnProperty(tab.windowId)) {
                            tabGroup[tab.windowId] = [];
                        }
                        if (tab.url !== newTabUrl) {
                            tabGroup[tab.windowId].push(tab.url);
                        }
                    }
                });
                var tabg = [];
                for (var k in tabGroup) {
                    if (tabGroup[k].length) {
                        tabg.push(tabGroup[k]);
                    }
                }
                data.sessions[message.name] = {};
                data.sessions[message.name]['tabs'] = tabg;
                _updateAndPostSettings({
                    sessions: data.sessions
                }, (message.quitAfterSaved ? _quit : undefined));
            });
        });
    };
    self.openSession = function(message, sender, sendResponse) {
        loadSettings('sessions', function(data) {
            if (data.sessions.hasOwnProperty(message.name)) {
                var urls = data.sessions[message.name]['tabs'];
                urls[0].forEach(function(url) {
                    chrome.tabs.create({
                        url: url,
                        active: false,
                        pinned: false
                    });
                });
                for (var i = 1; i < urls.length; i++) {
                    var a = urls[i];
                    chrome.windows.create({}, function(win) {
                        a.forEach(function(url) {
                            chrome.tabs.create({
                                windowId: win.id,
                                url: url,
                                active: false,
                                pinned: false
                            });
                        });
                    });
                }
                chrome.tabs.query({
                    url: newTabUrl
                }, function(tabs) {
                    chrome.tabs.remove(tabs.map(function(t) {
                        return t.id;
                    }));
                });
            }
        });
    };
    self.deleteSession = function(message, sender, sendResponse) {
        loadSettings('sessions', function(data) {
            delete data.sessions[message.name];
            _updateAndPostSettings({
                sessions: data.sessions
            });
        });
    };
    self.closeDownloadsShelf = function(message, sender, sendResponse) {
        if (message.clearHistory) {
            chrome.downloads.erase({"urlRegex": ".*"});
        } else {
            chrome.downloads.setShelfEnabled(false);
            chrome.downloads.setShelfEnabled(true);
        }
    };
    self.getDownloads = function(message, sender, sendResponse) {
        chrome.downloads.search(message.query, function(items) {
            _response(message, sendResponse, {
                downloads: items
            });
        });
    };
    self.download = function(message, sender, sendResponse) {
        chrome.downloads.download({
            url: message.url,
            filename: message.filename,
            saveAs: message.saveAs
        });
    };
    self.tabURLAccessed = function(message, sender, sendResponse) {
        if (sender.tab) {
            var tabId = sender.tab.id;
            _setScrollPos_bg(tabId);
            if (!tabURLs.hasOwnProperty(tabId)) {
                tabURLs[tabId] = {};
            }
            tabURLs[tabId][message.url] = message.title;
            return {
                active: sender.tab.active,
                index: conf.showTabIndices ? sender.tab.index + 1 : 0
            };
        } else {
            return {};
        }
    };
    self.getTabURLs = function(message, sender, sendResponse) {
        var tabURL = tabURLs[sender.tab.id] || {};
        tabURL = Object.keys(tabURL).map(function(u) {
            return {
                url: u,
                title: tabURL[u]
            };
        });
        return {
            urls: tabURL
        };
    };
    self.getTopURL = function(message, sender, sendResponse) {
        return {
            url: sender.tab ? sender.tab.url : ""
        };
    };

    /*
     * The road between a child frame's content script and the relay in its tab's
     * top frame (uiframe.js), both ways. It runs here rather than by window message
     * because nothing in a window message says who sent it -- a frame's page script
     * can post anything its content script can -- while only an extension's own
     * scripts can reach this. The sender's frame is named from `sender`, never from
     * the message, so a frame cannot speak for another.
     */
    self.relayToUiHost = function(message, sender, sendResponse) {
        if (!sender.tab || typeof sender.frameId !== "number" || sender.frameId === 0) {
            return;
        }
        sendTabMessage(sender.tab.id, 0, {
            subject: "relayToUiHost",
            message: message.message,
            frameId: sender.frameId,
            documentId: sender.documentId
        });
    };
    // only the top frame holds the relay, so only it may answer through here
    self.relayToFrame = function(message, sender, sendResponse) {
        if (!sender.tab || sender.frameId !== 0 || typeof message.frameId !== "number") {
            return;
        }
        const target = message.documentId
            ? { documentId: message.documentId }
            : { frameId: message.frameId };
        const p = chrome.tabs.sendMessage(sender.tab.id, {
            subject: "relayToFrame",
            message: message.message
        }, target);
        if (p) {
            // the frame may be gone, or navigated to a page with no content script
            p.catch(() => {});
        }
    };

    function updateProxy(message, cb) {
        loadSettings(['proxyMode', 'proxy', 'autoproxy_hosts'], function(proxyConf) {
            if (message.operation === "deleteProxyPair") {
                proxyConf.proxy.splice(message.number, 1);
                proxyConf.autoproxy_hosts.splice(message.number, 1);
            } else if (message.operation === "set") {
                proxyConf.proxyMode = message.mode;
                proxyConf.proxy = message.proxy;
                proxyConf.autoproxy_hosts = message.host;
            } else {
                if (message.mode) {
                    proxyConf.proxyMode = message.mode;
                }
                if (!message.number) {
                    message.number = 0;
                }
                if (message.proxy) {
                    proxyConf.proxy[message.number] = message.proxy;
                    if (proxyConf.autoproxy_hosts.length <= message.number) {
                        proxyConf.autoproxy_hosts[message.number] = [];
                    }
                }
                if (message.host) {
                    var hostsDict = dictFromArray(proxyConf.autoproxy_hosts[message.number], 1);
                    var hosts = message.host.split(/\s*[ ,\n]\s*/);
                    if (message.operation === "toggle") {
                        hosts.forEach(function(host) {
                            if (hostsDict.hasOwnProperty(host)) {
                                delete hostsDict[host];
                            } else {
                                hostsDict[host] = 1;
                            }
                        });
                    } else if (message.operation === "add") {
                        hosts.forEach(function(host) {
                            hostsDict[host] = 1;
                        });
                    } else {
                        hosts.forEach(function(host) {
                            delete hostsDict[host];
                        });
                    }
                    proxyConf.autoproxy_hosts[message.number] = Object.keys(hostsDict);
                }
            }
            var diffSet = {
                autoproxy_hosts: proxyConf.autoproxy_hosts,
                proxyMode: proxyConf.proxyMode,
                proxy: proxyConf.proxy
            };
            _updateAndPostSettings(diffSet);
            browser._applyProxySettings(proxyConf);
            cb && cb(diffSet);
        });
    }
    self.updateProxy = function(message, sender, sendResponse) {
        updateProxy(message, function(diffSet) {
            _response(message, sendResponse, diffSet);
        });
    };
    self.setZoom = function(message, sender, sendResponse) {
        var tabId = sender.tab.id;
        var zoomFactor = message.zoomFactor * message.repeats;
        if (zoomFactor == 0) {
            chrome.tabs.getZoomSettings(tabId, function(settings) {
                const defaultZoom = settings.defaultZoomFactor ?
                    settings.defaultZoomFactor : 1;
                chrome.tabs.setZoom(tabId, defaultZoom);
            });
        } else {
            chrome.tabs.getZoom(tabId, function(zf) {
                chrome.tabs.setZoom(tabId, zf + zoomFactor);
            });
        }
    };
    function _removeURL(uid, cb) {
        var type = uid[0], uid = uid.substr(1);
        if (type === 'B') {
            chrome.bookmarks.remove(uid, cb);
        } else if (type === 'H') {
            chrome.history.deleteUrl({url: uid}, cb);
        } else if (type === 'T') {
            uid = uid.split(":").map(function(u) {
                return parseInt(u);
            });
            chrome.windows.update(uid[0], {
                focused: true
            }, function() {
                chrome.tabs.remove(uid[1], cb);
            });
        } else if (type === 'M') {
            loadSettings('marks', function(data) {
                delete data.marks[uid];
                _updateAndPostSettings({marks: data.marks}, cb);
            });
        }
    }
    self.removeURL = function(message, sender, sendResponse) {
        var removed = 0,
            totalToRemoved = message.uid.length,
            uid = message.uid;
        if (typeof(message.uid) === "string") {
            totalToRemoved = 1;
            uid = [ message.uid ];
        }
        function _done() {
            removed ++;
            if (removed === totalToRemoved) {
                _response(message, sendResponse, {
                    response: "Done"
                });
            }
        }
        uid.forEach(function(u) {
            _removeURL(u, _done);
        });

    };
    self.localData = function(message, sender, sendResponse) {
        if (message.data.constructor === Object) {
            chrome.storage.local.set(message.data, function() {
            });
            // broadcast the change also, such as lastKeys
            // we would set lastKeys in sync to avoid breaching chrome.storage.sync.MAX_WRITE_OPERATIONS_PER_MINUTE
            _broadcastSettings(message.data);
        } else {
            // string or array of string keys
            chrome.storage.local.get(message.data, function(data) {
                _response(message, sendResponse, {
                    data: data
                });
            });
        }
    };
    self.captureVisibleTab = function(message, sender, sendResponse) {
        chrome.tabs.captureVisibleTab(null, {format: "png"}, function(dataUrl) {
            _response(message, sendResponse, {
                dataUrl: dataUrl
            });
        });
    };
    self.getCaptureSize = function(message, sender, sendResponse) {
        chrome.tabs.captureVisibleTab(null, {format: "png"}, function(dataUrl) {
            fetch(dataUrl)
                .then(function(res) {
                    return res.blob();
                })
                .then(function(blob) {
                    return createImageBitmap(blob);
                })
                .then(function(img) {
                    _response(message, sendResponse, {
                        width: img.width,
                        height: img.height
                    });
                });
        });
    };
    self.deleteHistoryOlderThan = function(message, sender, sendResponse) {
        var days = message.days || 0, hours = message.hours || 0;
        chrome.history.deleteRange({
            startTime: 0,
            endTime: new Date().getTime() - (days * 86400 + hours * 3600) * 1000
        }, function() {
        });
    };
    function removeBookmark(url, cb) {
        chrome.bookmarks.search({
            url: url
        }, function(bookmarks) {
            bookmarks.forEach(function(b) {
                chrome.bookmarks.remove(b.id);
            });
            cb && cb();
        });
    }
    self.removeBookmark = function(message, sender, sendResponse) {
        removeBookmark(sender.tab.url);
    };
    self.getBookmark = function(message, sender, sendResponse) {
        chrome.bookmarks.search({
            url: sender.tab.url
        }, function(bookmarks) {
            _response(message, sendResponse, {
                bookmarks: bookmarks
            });
        });
    };

    var _queueURLs = [];
    self.queueURLs = function(message, sender, sendResponse) {
        _queueURLs = _queueURLs.concat(message.urls);
    };
    self.getQueueURLs = function(message, sender, sendResponse) {
        return {
            queueURLs: _queueURLs
        };
    };
    self.clearQueueURLs = function(message, sender, sendResponse) {
        _queueURLs = [];
    };

    self.getVoices = function(message, sender, sendResponse) {
        chrome.tts.getVoices(function(voices) {
            _response(message, sendResponse, {
                voices: voices
            });
        });
    };

    self.read = function(message, sender, sendResponse) {
        var options = message.options || {};
        options.onEvent = function(ttsEvent) {
            // https://developer.chrome.com/docs/extensions/mv2/messaging/
            // If multiple pages are listening for onMessage events, only the first to call sendResponse()
            // for a particular event will succeed in sending the response. All other responses to that event will be ignored.
            //
            // Thus for the later events after `start` we will send them in sendTabMessage.
            if (ttsEvent.type === "start") {
                _response(message, sendResponse, {
                    ttsEvent: ttsEvent
                });
            } else {
                sendTabMessage(sender.tab.id, -1, {
                    subject: 'onTtsEvent',
                    ttsEvent: ttsEvent
                });
            }
        };
        chrome.tts.speak(message.content, options);
    };
    self.stopReading = function(message, sender, sendResponse) {
        chrome.tts.stop();
    };

    self.openIncognito = function(message, sender, sendResponse) {
        chrome.windows.create({"url": message.url, "incognito": true});
    };

    var userAgent;
    function onBeforeSendHeaders(details) {
        for (var i = 0; i < details.requestHeaders.length; ++i) {
            if (details.requestHeaders[i].name === 'User-Agent') {
                details.requestHeaders[i].value = userAgent;
                break;
            }
        }
        return {requestHeaders: details.requestHeaders};
    }

    // Safari writes through the native app, which sets the system pasteboard
    // directly, rather than through navigator.clipboard.writeText here: that call
    // runs in the background page, which by the time this message arrives has none
    // of the user activation the original keypress had, and WebKit enforces that
    // requirement strictly enough that the write fails unpredictably. Firefox's
    // background page is not held to that, so it keeps the direct call.
    //
    // Native contract: {command: "Clipboard.write", text}, answered with {} on
    // success or {error} on failure
    self.writeClipboard = function (message, sender, sendResponse) {
        if (browser.name === "Safari") {
            chrome.runtime.sendNativeMessage(_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_HOST_NAME, {command: "Clipboard.write", text: message.text}, function(response) {
                if (chrome.runtime.lastError) {
                    _response(message, sendResponse, {error: chrome.runtime.lastError.message});
                    return;
                }
                _response(message, sendResponse, response);
            });
        } else {
            navigator.clipboard.writeText(message.text).then(
                () => _response(message, sendResponse, {}),
                (err) => _response(message, sendResponse, {error: err && err.message ? err.message : String(err)})
            );
        }
    };
    self.readClipboard = function (message, sender, sendResponse) {
        // only for Safari
        chrome.runtime.sendNativeMessage(_common_utils_js__WEBPACK_IMPORTED_MODULE_0__.NATIVE_HOST_NAME, {command: "Clipboard.read"}, function(response) {
            _response(message, sendResponse, response);
        });
    };
    function toUTF8(str) {
        try {
            return decodeURIComponent(escape(str));
        } catch {
            return str;
        }
    }
    /*
     * The reply destination is captured per request, here in this closure, and must
     * stay that way: it cannot be hoisted into one variable that later requests
     * overwrite.
     *
     * Requests overlap. Several frames' content scripts wake this worker at once and
     * queue behind the provider read (see whenLlmProvidersReady), a provider streams
     * for as long as the model takes to answer, and nothing stops the user asking in
     * a second tab meanwhile. Read the destination at delivery time instead of
     * capturing it and it holds whoever asked LAST, so every earlier request's chunks
     * and its completion go to that frame: one tab's answer appears inside another,
     * and the frame that actually asked waits forever on a reply that was delivered
     * elsewhere -- which keeps its `llmResponse` booking and disables every LLM
     * feature there until a reload.
     */
    const llmClientOf = (sender) => ({
        tabId: sender.tab.id,
        frameId: sender.frameId,
        origin: sender.origin.toLowerCase(),
    });
    const sendLLMessage = (client, message) => {
        if (browser.name === "Safari" && chrome.runtime.getURL("/").toLowerCase().indexOf(client.origin) === 0) {
              chrome.runtime.sendMessage(message);
        } else {
            sendTabMessage(client.tabId, client.frameId, message);
        }
    };

    /*
     * The request in flight for each frame, so that `llmAbort` can cancel it.
     *
     * Keyed by frame because a frame only ever has one: every caller books the shared
     * `llmResponse` handler for the duration of a request, and there is nothing in a
     * reply to tell two of them apart anyway. The record still carries the request's
     * OWN name, since a frame's requests come one after another and an abort must not
     * be allowed to land on the wrong one -- see `llmAbort`.
     */
    const llmInFlight = {};
    const llmFrameKey = (client) => `${client.tabId}:${client.frameId}`;

    self.llmRequest = function (message, sender, sendResponse) {
        const client = llmClientOf(sender);
        const frame = llmFrameKey(client);

        /*
         * This request's own record, held in the closure for the same reason the
         * reply destination is: what it says must be about THIS request and not
         * about whichever one is newest by the time it is read.
         *
         * `cancelled` is what makes an abort silent. Cancelling a fetch does not
         * stop it reporting -- the rejection reaches `fail`, which sends a chunk and
         * a completion -- and by then the frame may have asked something new and
         * booked `llmResponse` again, so those two would land in the answer to the
         * NEW question and release its booking early. Nothing about the reply says
         * which request it belongs to, so the abandoned request is silenced here,
         * where that is still known.
         */
        const inFlight = { id: message.requestId, abort: null, cancelled: false };
        llmInFlight[frame] = inFlight;


        const send = (msg) => {
            if (inFlight.cancelled) {
                return;
            }
            sendLLMessage(client, msg);
        };
        // the frame is free again, unless a newer request has since claimed the slot
        const finished = () => {
            if (llmInFlight[frame] === inFlight) {
                delete llmInFlight[frame];
            }
        };

        const provider = message.provider;
        // the request may be what woke this worker, in which case the providers the
        // previous one held have not been read back yet -- see whenLlmProvidersReady
        whenLlmProvidersReady(function() {
            if (inFlight.cancelled) {
                // stopped while queued behind the provider read: there is nothing to
                // abort yet, so not starting it is the abort
                return;
            }
            if (_llm_js__WEBPACK_IMPORTED_MODULE_1__["default"].hasOwnProperty(provider)) {
                const llmClient = _llm_js__WEBPACK_IMPORTED_MODULE_1__["default"][provider];
                inFlight.abort = llmClient(message, {
                    onComplete: (message) => {
                        if (message.content && message.content.constructor.name === "Array") {
                            message.content = message.content.map((c) => {
                                return c.type === "text" ? { type: "text", text: toUTF8(c.text) } : c;
                            });
                        }
                        finished();
                        send({
                            subject: 'llmResponse',
                            message,
                            done: true
                        });
                    },
                    onChunk: (chunk) => {
                        send({
                            subject: 'llmResponse',
                            chunk: toUTF8(chunk)
                        });
                    },
                });
                if (inFlight.cancelled && inFlight.abort) {
                    // the abort arrived while the provider was starting up, before
                    // there was anything to call it on
                    inFlight.abort();
                }
            } else {
                /*
                 * The same two messages a provider sends, never one carrying both:
                 * every caller reads `chunk` and `done` as alternatives, so a message
                 * with both is delivered as a chunk and its completion is never seen
                 * -- which leaves the caller's `llmResponse` booking held forever and
                 * silently disables every LLM feature in that frame until a reload.
                 */
                finished();
                send({
                    subject: 'llmResponse',
                    chunk: `**Warning:** There is no LLM provider ${provider} implemented.`
                });
                send({
                    subject: 'llmResponse',
                    message: {},
                    done: true
                });
            }
        });
    };
    /**
     * Cancel the request this frame has in flight, for a user who stopped a chat
     * mid-answer (llmchat.js `stopTurn`).
     *
     * The point is the connection, not the bookkeeping: while it is open the model
     * goes on generating and the user goes on paying for tokens nobody will read.
     * Nothing is sent back, and nothing more from that request reaches the frame --
     * see `cancelled` above -- so the frame is free to ask again immediately.
     *
     * `requestId` says WHICH request is being abandoned, and one that names a request
     * this frame is no longer running does nothing. That silence is the whole reason
     * to check: cancelling makes a request stop reporting, so cancelling the wrong
     * one leaves the frame waiting for an answer that will never come, holding the
     * shared booking, with every LLM feature in it dead until a reload. A caller that
     * sends no name still cancels whatever is in flight, which is all a caller with
     * one request at a time can mean.
     *
     * A frame with nothing in flight is not an error either: an abort races a reply
     * that was already on its way, and the caller cannot know which won.
     */
    self.llmAbort = function (message, sender, sendResponse) {
        const frame = llmFrameKey(llmClientOf(sender));
        const inFlight = llmInFlight[frame];
        if (!inFlight) {
            return;
        }
        if (message.requestId !== undefined && inFlight.id !== message.requestId) {
            return;
        }
        delete llmInFlight[frame];
        inFlight.cancelled = true;
        if (inFlight.abort) {
            inFlight.abort();
        }
    };
    self.getAllLlmProviders = function (message, sender, sendResponse) {
        // the same wait: a woken worker would otherwise report only the built-in
        // providers, leaving the user's own out of the list they pick from
        whenLlmProvidersReady(function() {
            _response(message, sendResponse, {
                providers: Object.keys(_llm_js__WEBPACK_IMPORTED_MODULE_1__["default"]).filter(p => p !== 'custom')
            });
        });
    };

    self.getContainerName = browser._getContainerName(self, _response);
    self.getContainers = browser._getContainers ? browser._getContainers(self, _response) : function(message, sender, sendResponse) {
        _response(message, sendResponse, { containers: [] });
    };
    chrome.runtime.setUninstallURL("http://brookhong.github.io/2018/01/30/why-did-you-uninstall-surfingkeys.html");

    self.connectNative = function (message, sender, sendResponse) {
        if (browser.nvimServer && browser.nvimServer.instance) {
            browser.nvimServer.instance.then(({url, nm}) => {
                nm.postMessage({
                    mode: message.mode
                });
                _response(message, sendResponse, {
                    url,
                });
            }).catch((error) => {
                _response(message, sendResponse, {
                    error,
                });
            });
        }
    };
}




/***/ },

/***/ "./src/common/utils.js"
/*!*****************************!*\
  !*** ./src/common/utils.js ***!
  \*****************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   LOG: () => (/* binding */ LOG),
/* harmony export */   NATIVE_HOST_NAME: () => (/* binding */ NATIVE_HOST_NAME),
/* harmony export */   NATIVE_LOCAL_PATH: () => (/* binding */ NATIVE_LOCAL_PATH),
/* harmony export */   filterByTitleOrUrl: () => (/* binding */ filterByTitleOrUrl),
/* harmony export */   regexFromString: () => (/* binding */ regexFromString)
/* harmony export */ });
function LOG(level, msg) {
    // To turn on all levels: chrome.storage.local.set({"logLevels": ["log", "warn", "error"]})
    chrome.storage.local.get(["logLevels"], (r) => {
        const logLevels = r && r.logLevels || ["error"];
        if (["log", "warn", "error"].indexOf(level) !== -1 && logLevels.indexOf(level) !== -1) {
            console[level](msg);
        }
    });
}

function regexFromString(str, caseSensitive, highlight) {
    var rxp = null;
    const flags = caseSensitive ? "" : "i";
    str = str.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&');
    if (highlight) {
        rxp = new RegExp(str.replace(/\s+/, "\|"), flags);
    } else {
        var words = str.split(/\s+/).map(function(w) {
            return `(?=.*${w})`;
        }).join('');
        rxp = new RegExp(`^${words}.*$`, flags);
    }
    return rxp;
}

function filterByTitleOrUrl(urls, query, caseSensitive) {
    if (query && query.length) {
        var rxp = regexFromString(query, caseSensitive, false);
        urls = urls.filter(function(b) {
            return rxp.test(b.title) || rxp.test(b.url);
        });
    }
    return urls;
}

// `settings.localPath` set to this reads the snippets from ~/.surfingkeys.js through
// the native app instead of fetching a URL. Shared because the options page must
// pass it to the background untouched, while it rewrites every other value into a
// URL.
const NATIVE_LOCAL_PATH = "<native>";

// The name every native message is addressed to. On Chrome and Firefox it must equal
// the "name" in the host manifest (src/nvim/server/Readme.md); Safari ignores it and
// routes to its containing app, so a wrong name is only noticed off Safari.
const NATIVE_HOST_NAME = "surfingkeys";




/***/ },

/***/ "./node_modules/aws4fetch/dist/aws4fetch.esm.mjs"
/*!*******************************************************!*\
  !*** ./node_modules/aws4fetch/dist/aws4fetch.esm.mjs ***!
  \*******************************************************/
(__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   AwsClient: () => (/* binding */ AwsClient),
/* harmony export */   AwsV4Signer: () => (/* binding */ AwsV4Signer)
/* harmony export */ });
/**
 * @license MIT <https://opensource.org/licenses/MIT>
 * @copyright Michael Hart 2024
 */
const encoder = new TextEncoder();
const HOST_SERVICES = {
  appstream2: 'appstream',
  cloudhsmv2: 'cloudhsm',
  email: 'ses',
  marketplace: 'aws-marketplace',
  mobile: 'AWSMobileHubService',
  pinpoint: 'mobiletargeting',
  queue: 'sqs',
  'git-codecommit': 'codecommit',
  'mturk-requester-sandbox': 'mturk-requester',
  'personalize-runtime': 'personalize',
};
const UNSIGNABLE_HEADERS = new Set([
  'authorization',
  'content-type',
  'content-length',
  'user-agent',
  'presigned-expires',
  'expect',
  'x-amzn-trace-id',
  'range',
  'connection',
]);
class AwsClient {
  constructor({ accessKeyId, secretAccessKey, sessionToken, service, region, cache, retries, initRetryMs }) {
    if (accessKeyId == null) throw new TypeError('accessKeyId is a required option')
    if (secretAccessKey == null) throw new TypeError('secretAccessKey is a required option')
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    this.service = service;
    this.region = region;
    this.cache = cache || new Map();
    this.retries = retries != null ? retries : 10;
    this.initRetryMs = initRetryMs || 50;
  }
  async sign(input, init) {
    if (input instanceof Request) {
      const { method, url, headers, body } = input;
      init = Object.assign({ method, url, headers }, init);
      if (init.body == null && headers.has('Content-Type')) {
        init.body = body != null && headers.has('X-Amz-Content-Sha256') ? body : await input.clone().arrayBuffer();
      }
      input = url;
    }
    const signer = new AwsV4Signer(Object.assign({ url: input.toString() }, init, this, init && init.aws));
    const signed = Object.assign({}, init, await signer.sign());
    delete signed.aws;
    try {
      return new Request(signed.url.toString(), signed)
    } catch (e) {
      if (e instanceof TypeError) {
        return new Request(signed.url.toString(), Object.assign({ duplex: 'half' }, signed))
      }
      throw e
    }
  }
  async fetch(input, init) {
    for (let i = 0; i <= this.retries; i++) {
      const fetched = fetch(await this.sign(input, init));
      if (i === this.retries) {
        return fetched
      }
      const res = await fetched;
      if (res.status < 500 && res.status !== 429) {
        return res
      }
      await new Promise(resolve => setTimeout(resolve, Math.random() * this.initRetryMs * Math.pow(2, i)));
    }
    throw new Error('An unknown error occurred, ensure retries is not negative')
  }
}
class AwsV4Signer {
  constructor({ method, url, headers, body, accessKeyId, secretAccessKey, sessionToken, service, region, cache, datetime, signQuery, appendSessionToken, allHeaders, singleEncode }) {
    if (url == null) throw new TypeError('url is a required option')
    if (accessKeyId == null) throw new TypeError('accessKeyId is a required option')
    if (secretAccessKey == null) throw new TypeError('secretAccessKey is a required option')
    this.method = method || (body ? 'POST' : 'GET');
    this.url = new URL(url);
    this.headers = new Headers(headers || {});
    this.body = body;
    this.accessKeyId = accessKeyId;
    this.secretAccessKey = secretAccessKey;
    this.sessionToken = sessionToken;
    let guessedService, guessedRegion;
    if (!service || !region) {
[guessedService, guessedRegion] = guessServiceRegion(this.url, this.headers);
    }
    this.service = service || guessedService || '';
    this.region = region || guessedRegion || 'us-east-1';
    this.cache = cache || new Map();
    this.datetime = datetime || new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    this.signQuery = signQuery;
    this.appendSessionToken = appendSessionToken || this.service === 'iotdevicegateway';
    this.headers.delete('Host');
    if (this.service === 's3' && !this.signQuery && !this.headers.has('X-Amz-Content-Sha256')) {
      this.headers.set('X-Amz-Content-Sha256', 'UNSIGNED-PAYLOAD');
    }
    const params = this.signQuery ? this.url.searchParams : this.headers;
    params.set('X-Amz-Date', this.datetime);
    if (this.sessionToken && !this.appendSessionToken) {
      params.set('X-Amz-Security-Token', this.sessionToken);
    }
    this.signableHeaders = ['host', ...this.headers.keys()]
      .filter(header => allHeaders || !UNSIGNABLE_HEADERS.has(header))
      .sort();
    this.signedHeaders = this.signableHeaders.join(';');
    this.canonicalHeaders = this.signableHeaders
      .map(header => header + ':' + (header === 'host' ? this.url.host : (this.headers.get(header) || '').replace(/\s+/g, ' ')))
      .join('\n');
    this.credentialString = [this.datetime.slice(0, 8), this.region, this.service, 'aws4_request'].join('/');
    if (this.signQuery) {
      if (this.service === 's3' && !params.has('X-Amz-Expires')) {
        params.set('X-Amz-Expires', '86400');
      }
      params.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
      params.set('X-Amz-Credential', this.accessKeyId + '/' + this.credentialString);
      params.set('X-Amz-SignedHeaders', this.signedHeaders);
    }
    if (this.service === 's3') {
      try {
        this.encodedPath = decodeURIComponent(this.url.pathname.replace(/\+/g, ' '));
      } catch (e) {
        this.encodedPath = this.url.pathname;
      }
    } else {
      this.encodedPath = this.url.pathname.replace(/\/+/g, '/');
    }
    if (!singleEncode) {
      this.encodedPath = encodeURIComponent(this.encodedPath).replace(/%2F/g, '/');
    }
    this.encodedPath = encodeRfc3986(this.encodedPath);
    const seenKeys = new Set();
    this.encodedSearch = [...this.url.searchParams]
      .filter(([k]) => {
        if (!k) return false
        if (this.service === 's3') {
          if (seenKeys.has(k)) return false
          seenKeys.add(k);
        }
        return true
      })
      .map(pair => pair.map(p => encodeRfc3986(encodeURIComponent(p))))
      .sort(([k1, v1], [k2, v2]) => k1 < k2 ? -1 : k1 > k2 ? 1 : v1 < v2 ? -1 : v1 > v2 ? 1 : 0)
      .map(pair => pair.join('='))
      .join('&');
  }
  async sign() {
    if (this.signQuery) {
      this.url.searchParams.set('X-Amz-Signature', await this.signature());
      if (this.sessionToken && this.appendSessionToken) {
        this.url.searchParams.set('X-Amz-Security-Token', this.sessionToken);
      }
    } else {
      this.headers.set('Authorization', await this.authHeader());
    }
    return {
      method: this.method,
      url: this.url,
      headers: this.headers,
      body: this.body,
    }
  }
  async authHeader() {
    return [
      'AWS4-HMAC-SHA256 Credential=' + this.accessKeyId + '/' + this.credentialString,
      'SignedHeaders=' + this.signedHeaders,
      'Signature=' + (await this.signature()),
    ].join(', ')
  }
  async signature() {
    const date = this.datetime.slice(0, 8);
    const cacheKey = [this.secretAccessKey, date, this.region, this.service].join();
    let kCredentials = this.cache.get(cacheKey);
    if (!kCredentials) {
      const kDate = await hmac('AWS4' + this.secretAccessKey, date);
      const kRegion = await hmac(kDate, this.region);
      const kService = await hmac(kRegion, this.service);
      kCredentials = await hmac(kService, 'aws4_request');
      this.cache.set(cacheKey, kCredentials);
    }
    return buf2hex(await hmac(kCredentials, await this.stringToSign()))
  }
  async stringToSign() {
    return [
      'AWS4-HMAC-SHA256',
      this.datetime,
      this.credentialString,
      buf2hex(await hash(await this.canonicalString())),
    ].join('\n')
  }
  async canonicalString() {
    return [
      this.method.toUpperCase(),
      this.encodedPath,
      this.encodedSearch,
      this.canonicalHeaders + '\n',
      this.signedHeaders,
      await this.hexBodyHash(),
    ].join('\n')
  }
  async hexBodyHash() {
    let hashHeader = this.headers.get('X-Amz-Content-Sha256') || (this.service === 's3' && this.signQuery ? 'UNSIGNED-PAYLOAD' : null);
    if (hashHeader == null) {
      if (this.body && typeof this.body !== 'string' && !('byteLength' in this.body)) {
        throw new Error('body must be a string, ArrayBuffer or ArrayBufferView, unless you include the X-Amz-Content-Sha256 header')
      }
      hashHeader = buf2hex(await hash(this.body || ''));
    }
    return hashHeader
  }
}
async function hmac(key, string) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    typeof key === 'string' ? encoder.encode(key) : key,
    { name: 'HMAC', hash: { name: 'SHA-256' } },
    false,
    ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(string))
}
async function hash(content) {
  return crypto.subtle.digest('SHA-256', typeof content === 'string' ? encoder.encode(content) : content)
}
const HEX_CHARS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'a', 'b', 'c', 'd', 'e', 'f'];
function buf2hex(arrayBuffer) {
  const buffer = new Uint8Array(arrayBuffer);
  let out = '';
  for (let idx = 0; idx < buffer.length; idx++) {
    const n = buffer[idx];
    out += HEX_CHARS[(n >>> 4) & 0xF];
    out += HEX_CHARS[n & 0xF];
  }
  return out
}
function encodeRfc3986(urlEncodedStr) {
  return urlEncodedStr.replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}
function guessServiceRegion(url, headers) {
  const { hostname, pathname } = url;
  if (hostname.endsWith('.on.aws')) {
    const match = hostname.match(/^[^.]{1,63}\.lambda-url\.([^.]{1,63})\.on\.aws$/);
    return match != null ? ['lambda', match[1] || ''] : ['', '']
  }
  if (hostname.endsWith('.r2.cloudflarestorage.com')) {
    return ['s3', 'auto']
  }
  if (hostname.endsWith('.backblazeb2.com')) {
    const match = hostname.match(/^(?:[^.]{1,63}\.)?s3\.([^.]{1,63})\.backblazeb2\.com$/);
    return match != null ? ['s3', match[1] || ''] : ['', '']
  }
  const match = hostname.replace('dualstack.', '').match(/([^.]{1,63})\.(?:([^.]{0,63})\.)?amazonaws\.com(?:\.cn)?$/);
  let service = (match && match[1]) || '';
  let region = match && match[2];
  if (region === 'us-gov') {
    region = 'us-gov-west-1';
  } else if (region === 's3' || region === 's3-accelerate') {
    region = 'us-east-1';
    service = 's3';
  } else if (service === 'iot') {
    if (hostname.startsWith('iot.')) {
      service = 'execute-api';
    } else if (hostname.startsWith('data.jobs.iot.')) {
      service = 'iot-jobs-data';
    } else {
      service = pathname === '/mqtt' ? 'iotdevicegateway' : 'iotdata';
    }
  } else if (service === 'autoscaling') {
    const targetPrefix = (headers.get('X-Amz-Target') || '').split('.')[0];
    if (targetPrefix === 'AnyScaleFrontendService') {
      service = 'application-autoscaling';
    } else if (targetPrefix === 'AnyScaleScalingPlannerFrontendService') {
      service = 'autoscaling-plans';
    }
  } else if (region == null && service.startsWith('s3-')) {
    region = service.slice(3).replace(/^fips-|^external-1/, '');
    service = 's3';
  } else if (service.endsWith('-fips')) {
    service = service.slice(0, -5);
  } else if (region && /-\d$/.test(service) && !/-\d$/.test(region)) {
[service, region] = [region, service];
  }
  return [HOST_SERVICES[service] || service, region || '']
}




/***/ }

/******/ 	});
/************************************************************************/
/******/ 	// The module cache
/******/ 	var __webpack_module_cache__ = {};
/******/
/******/ 	// The require function
/******/ 	function __webpack_require__(moduleId) {
/******/ 		// Check if module is in cache
/******/ 		var cachedModule = __webpack_module_cache__[moduleId];
/******/ 		if (cachedModule !== undefined) {
/******/ 			return cachedModule.exports;
/******/ 		}
/******/ 		// Create a new module (and put it into the cache)
/******/ 		var module = __webpack_module_cache__[moduleId] = {
/******/ 			// no module.id needed
/******/ 			// no module.loaded needed
/******/ 			exports: {}
/******/ 		};
/******/
/******/ 		// Execute the module function
/******/ 		if (!(moduleId in __webpack_modules__)) {
/******/ 			delete __webpack_module_cache__[moduleId];
/******/ 			var e = new Error("Cannot find module '" + moduleId + "'");
/******/ 			e.code = 'MODULE_NOT_FOUND';
/******/ 			throw e;
/******/ 		}
/******/ 		__webpack_modules__[moduleId](module, module.exports, __webpack_require__);
/******/
/******/ 		// Return the exports of the module
/******/ 		return module.exports;
/******/ 	}
/******/
/************************************************************************/
/******/ 	/* webpack/runtime/define property getters */
/******/ 	// define getter/value functions for harmony exports
/******/ 	__webpack_require__.d = (exports, definition) => {
/******/ 		for(var key in definition) {
/******/ 			if(__webpack_require__.o(definition, key) && !__webpack_require__.o(exports, key)) {
/******/ 				Object.defineProperty(exports, key, { enumerable: true, get: definition[key] });
/******/ 			}
/******/ 		}
/******/ 	};
/******/
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop));
/******/
/******/ 	/* webpack/runtime/make namespace object */
/******/ 	// define __esModule on exports
/******/ 	__webpack_require__.r = (exports) => (Object.defineProperties(exports, { [Symbol.toStringTag]: { value: 'Module' }, __esModule: { value: true } }));
/******/
/************************************************************************/
let __webpack_exports__ = {};
// This entry needs to be wrapped in an IIFE because it needs to be isolated against other modules in the chunk.
(() => {
/*!***********************************!*\
  !*** ./src/background/firefox.js ***!
  \***********************************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _start_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ./start.js */ "./src/background/start.js");
/* harmony import */ var _nvim_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./nvim.js */ "./src/background/nvim.js");



function loadRawSettings(keys, cb, defaultSet) {
    var rawSet = defaultSet || {};
    chrome.storage.local.get(null, async function(localSet) {
        const configFile = await browser.surfingkeysNative.getConfigFile();
        if (configFile) {
            localSet.localPath = configFile;
            localSet.showAdvanced = true;
        }
        var localSavedAt = localSet.savedAt || 0;
        (0,_start_js__WEBPACK_IMPORTED_MODULE_0__.extendObject)(rawSet, localSet);
        var subset = (0,_start_js__WEBPACK_IMPORTED_MODULE_0__.getSubSettings)(rawSet, keys);
        if (chrome.runtime.lastError) {
            subset.error = "Settings sync may not work thoroughly because of: " + chrome.runtime.lastError.message;
        }
        cb(subset);
    });
}

function _applyProxySettings(proxyConf) {
}

function _setNewTabUrl(){
    return "about:newtab";
}

function _getContainerName(self, _response) {
    return function (message, sender, sendResponse){
        var cookieStoreId = sender.tab.cookieStoreId;
        native.getContainers().then(function(containers){
            const container = containers.find((c) => c.cookieStoreId === cookieStoreId);
            _response(message, sendResponse, {
                name : container ? container.name : null
            });
        }, function(err){
            _response(message, sendResponse, {
                name : null
            });});
    };
}

/*
 * Marks, sessions and past searches stay in the storage of the add-on, so that they are the same on all
 * pages. The browser asks for them here.
 */
async function answerBrowser(self, name, data) {
    const { findHistory = [], marks = {}, sessions = {} } =
        await browser.storage.local.get(["findHistory", "marks", "sessions"]);
    switch (name) {
        case "getMarks":
            return marks;
        case "addMark": {
            const { mark, ...info } = data;
            self.addVIMark({ mark: { [mark]: info } });
            break;
        }
        case "getFindHistory":
            return findHistory;
        case "addFindHistory":
            self.updateInputHistory({ find: data.query });
            break;
        case "clearHistory":
            self.updateInputHistory({ [data.name]: [] });
            break;
        case "getSessions":
            return Object.entries(sessions).map(([name, { tabs }]) => ({
                name,
                count: tabs.flat().length
            }));
        case "createSession":
        case "openSession":
        case "deleteSession":
            self[name]({ name: data.name });
            break;
    }
}

function registerNativeActions(self, _response) {
    const native = browser.surfingkeysNative;
    self.setNativeConfig = function (message) {
        native.setConfig(message.config);
    };
    self.runNativeCommand = function (message, sender) {
        native.runCommand(sender.tab.id, message.command, message.count);
    };
    self.openURLBar = function (message, sender, sendResponse) {
        native.openURLBar(sender.tab.id, message.command, message.options).then((opened) => {
            _response(message, sendResponse, { opened });
        });
    };
    self.showNativeHelp = function (message, sender, sendResponse) {
        native.showHelp(sender.tab.id, message.rows).then((opened) => {
            _response(message, sendResponse, { opened });
        });
    };
    self.showNotice = function ({ text, duration }, sender) {
        native.showNotice(sender.tab.id, { text, duration });
    };
    const settings = ["basicMappings", "disabledSearchAliases", "localPath", "showAdvanced", "snippets"];
    browser.storage.local.onChanged.addListener((changes) => {
        if (settings.some((name) => name in changes)) {
            native.reloadConfig();
        }
    });
    const passBlocklist = () => browser.storage.local.get("blocklist")
        .then(({ blocklist = {} }) => native.setBlocklist(blocklist));
    browser.storage.local.onChanged.addListener((changes) => {
        if ("blocklist" in changes) {
            passBlocklist();
        }
    });
    passBlocklist();
    native.onRequest.addListener((name, data) => answerBrowser(self, name, data));
    // start() has yet to define these when it gets here.
    queueMicrotask(() => {
        self.jumpVIMark = function (message, sender) {
            native.jumpToMark(sender.tab.id, message.mark);
        };
        self.historyTab = function (message, sender) {
            const command = message.hasOwnProperty("index")
                ? (message.index === 0 ? "firstActivatedTab" : "lastActivatedTab")
                : (message.backward ? "tabHistoryBack" : "tabHistoryForward");
            native.runCommand(sender.tab.id, command, message.repeats || 1);
        };
    });
    self.getNativeSearch = function (message, sender, sendResponse) {
        native.getDefaultSearch(!!sender.tab?.incognito).then((engine) => {
            _response(message, sendResponse, { engine });
        });
    };
}

function _getContainers(self, _response) {
    registerNativeActions(self, _response);
    return function (message, sender, sendResponse){
        native.getContainers().then(function(containers){
            _response(message, sendResponse, {
                containers: containers
            });
        }, function(err){
            _response(message, sendResponse, {
                containers: []
            });
        });
    };
}

function getLatestHistoryItem(text, maxResults, cb) {
    chrome.history.search({
        startTime: 0,
        text,
        maxResults
    }, function(items) {
        cb(items);
    });
}

// A message to a tab without the content script ends up in the browser console.
const tabsWithContentScript = new Set();
chrome.runtime.onMessage.addListener((message, { tab }) => {
    if (tab) {
        tabsWithContentScript.add(tab.id);
    }
});
chrome.tabs.onRemoved.addListener((tabId) => tabsWithContentScript.delete(tabId));

(0,_start_js__WEBPACK_IMPORTED_MODULE_0__.start)({
    hasContentScript: (tabId) => tabsWithContentScript.has(tabId),
    name: "Firefox",
    detectTabTitleChange: true,
    getLatestHistoryItem,
    loadRawSettings,
    nvimServer: (0,_nvim_js__WEBPACK_IMPORTED_MODULE_1__.createNvimServer)(),
    _applyProxySettings,
    _setNewTabUrl,
    _getContainerName,
    _getContainers
});

})();

/******/ })()
;
