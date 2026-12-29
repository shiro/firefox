/******/ (() => { // webpackBootstrap
/******/ 	"use strict";
/******/ 	var __webpack_modules__ = ({

/***/ "./src/content_scripts/common/keyboardUtils.js"
/*!*****************************************************!*\
  !*** ./src/content_scripts/common/keyboardUtils.js ***!
  \*****************************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (__WEBPACK_DEFAULT_EXPORT__)
/* harmony export */ });
const KeyboardUtils = {
    keyCodesMac: {
        Minus: ["-", "_"],
        Equal: ["=", "+"],
        BracketLeft: ["[", "{"],
        BracketRight: ["]", "}"],
        Backslash: ["\\", "|"],
        Semicolon: [";", ":"],
        Quote: ["'", "\""],
        Comma: [",", "<"],
        Period: [".", ">"],
        Slash: ["/", "?"]
    },
    keyCodes: {
        ESC: 27,
        backspace: 8,
        deleteKey: 46,
        enter: 13,
        ctrlEnter: 10,
        space: 32,
        shiftKey: 16,
        ctrlKey: 17,
        f1: 112,
        f12: 123,
        comma: 188,
        tab: 9,
        downArrow: 40,
        upArrow: 38
    },
    modifierKeys: {
        16: "Shift",
        17: "Ctrl",
        18: "Alt",
        91: "Meta",
        92: "Meta",
        93: "ContextMenu",
        229: "Process"
    },
    keyNames: {
        8:   'Backspace',
        9:   'Tab',
        12:  'NumLock',
        27:  'Esc',
        32:  'Space',
        46:  'Delete',
    },
    keyIdentifierCorrectionMap: {
        "U+00C0": ["U+0060", "U+007E"],
        "U+0030": ["U+0030", "U+0029"],
        "U+0031": ["U+0031", "U+0021"],
        "U+0032": ["U+0032", "U+0040"],
        "U+0033": ["U+0033", "U+0023"],
        "U+0034": ["U+0034", "U+0024"],
        "U+0035": ["U+0035", "U+0025"],
        "U+0036": ["U+0036", "U+005E"],
        "U+0037": ["U+0037", "U+0026"],
        "U+0038": ["U+0038", "U+002A"],
        "U+0039": ["U+0039", "U+0028"],
        "U+00BD": ["U+002D", "U+005F"],
        "U+00BB": ["U+003D", "U+002B"],
        "U+00DB": ["U+005B", "U+007B"],
        "U+00DD": ["U+005D", "U+007D"],
        "U+00DC": ["U+005C", "U+007C"],
        "U+00BA": ["U+003B", "U+003A"],
        "U+00DE": ["U+0027", "U+0022"],
        "U+00BC": ["U+002C", "U+003C"],
        "U+00BE": ["U+002E", "U+003E"],
        "U+00BF": ["U+002F", "U+003F"]
    },
};

KeyboardUtils.platform = "Windows";
if (typeof(navigator) !== 'undefined') {
    if (navigator.platform.indexOf("Mac") !== -1) {
        KeyboardUtils.platform = "Mac";
    } else if (navigator.userAgent.indexOf("Linux") !== -1) {
        KeyboardUtils.platform = "Linux";
    }
}

KeyboardUtils.getKeyChar = function(event) {
    var character;
    if (event.keyCode in this.modifierKeys) {
        character = "";
    } else {
        if (this.keyNames.hasOwnProperty(event.keyCode)) {
            character = "{0}".format(this.keyNames[event.keyCode]);
        } else {
            character = event.key || "";
            if (["Shift", "Meta", "Alt", "Ctrl"].indexOf(character) !== -1) {
                character = "";
            }
            if (!character) {
                if (event.keyIdentifier) {
                    // keep for chrome version below 52
                    if (event.keyIdentifier.slice(0, 2) !== "U+") {
                        character = "{0}".format(event.keyIdentifier);
                    } else {
                        var keyIdentifier = event.keyIdentifier;
                        if ((KeyboardUtils.platform === "Windows" || KeyboardUtils.platform === "Linux") && this.keyIdentifierCorrectionMap[keyIdentifier]) {
                            var correctedIdentifiers = this.keyIdentifierCorrectionMap[keyIdentifier];
                            keyIdentifier = event.shiftKey ? correctedIdentifiers[1] : correctedIdentifiers[0];
                        }
                        var unicodeKeyInHex = "0x" + keyIdentifier.substring(2);
                        character = String.fromCharCode(parseInt(unicodeKeyInHex));
                        character = event.shiftKey ? character : character.toLowerCase();
                    }
                }
            } else {
                if (character.charCodeAt(0) > 127   // Alt-s is ß under Mac
                    || character === "Dead"         // Alt-i is Dead under Mac
                ) {
                    if (event.keyCode < 127) {
                        character = String.fromCharCode(event.keyCode);
                        character = event.shiftKey ? character : character.toLowerCase();
                    } else if (this.keyCodesMac.hasOwnProperty(event.code)) {
                        // Alt-/ or Alt-?
                        character = this.keyCodesMac[event.code][event.shiftKey ? 1 : 0];
                    }
                } else if (character === "Unidentified") {
                    // for IME on
                    character = "";
                }
            }
        }
        if (event.shiftKey && character.length > 1) {
            character = "Shift-" + character;
        }
        if (character.length > 0) {
            if (event.metaKey) {
                character = "Meta-" + character;
            }
            if (event.altKey) {
                character = "Alt-" + character;
            }
            if (event.ctrlKey) {
                character = "Ctrl-" + character;
            }
        }
        if (character.length > 1) {
            character = "<{0}>".format(character);
        }
    }
    if (KeyboardUtils.decodeKeystroke(KeyboardUtils.encodeKeystroke(character)) === character) {
        character = KeyboardUtils.encodeKeystroke(character);
    }
    return character;
};

KeyboardUtils.isWordChar = function(event) {
    return (event.keyCode < 123 && event.keyCode >= 97 || event.keyCode < 91 && event.keyCode >= 65 || event.keyCode < 58 && event.keyCode >= 48);
};

function _encodeKeystroke(s, k) {
    var mod = 0;
    if (s.indexOf("Ctrl-") !== -1) {
        mod |= 1;
    }
    if (s.indexOf("Alt-") !== -1) {
        mod |= 2;
    }
    if (s.indexOf("Meta-") !== -1) {
        mod |= 4;
    }
    if (s.indexOf("Shift-") !== -1) {
        mod |= 8;
    }
    var code;
    if (k.length > 1) {
        code = 256 + KeyboardUtils.specialKeys.indexOf(k);
    } else {
        code = k.charCodeAt(0);
    }

    // <flag: always 1><flag: 1 bit, 0 for visible keys, 1 for invisible keys><key: 8 bits><mod: 4 bits>
    code = 8192 + (code << 4) + mod;
    return String.fromCharCode(code);
}
KeyboardUtils.encodeKeystroke = function (s) {
    var ekp = /<(?:Ctrl-)?(?:Alt-)?(?:Meta-)?(?:Shift-)?([^>]+|.)>/g;
    var mtches, ret = "", lastIndex = 0;
    while ((mtches = ekp.exec(s)) !== null) {
        ret += s.substr(lastIndex, mtches.index - lastIndex);
        ret += _encodeKeystroke(mtches[0], mtches[1]);
        lastIndex = ekp.lastIndex;
    }
    ret += s.substr(lastIndex);
    return ret;
};

KeyboardUtils.specialKeys = ['Esc', 'Space', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Enter', 'Tab', 'Delete', 'End', 'Home', 'Insert', 'NumLock', 'PageDown', 'PageUp', 'Pause', 'ScrollLock', 'CapsLock', 'PrintScreen', 'Escape', 'Hyper'];

KeyboardUtils.decodeKeystroke = function (s) {
    var ret = "";
    for (var i = 0; i < s.length; i++) {
        var r = s[i].charCodeAt(0);
        if (r > 8192) {
            r = r - 8192;
            var flag = r >> 12,
                key = (r % 4096) >> 4,
                mod = r & 15;
            if (flag) {
                r = KeyboardUtils.specialKeys[key % 256];
            } else {
                r = String.fromCharCode(key);
            }
            if (mod & 8) {
                r = "Shift-" + r;
            }
            if (mod & 4) {
                r = "Meta-" + r;
            }
            if (mod & 2) {
                r = "Alt-" + r;
            }
            if (mod & 1) {
                r = "Ctrl-" + r;
            }
            ret += "<" + r + ">";
        } else {
            ret += s[i];
        }
    }
    return ret;
};

/* harmony default export */ const __WEBPACK_DEFAULT_EXPORT__ = (KeyboardUtils);


/*
 * test code
 *

// <Esc>: ✐: <Esc>
// <Alt-Space>: ⤑: <Alt-Space>
// <Ctrl-Alt-F7>: ⨘: <Ctrl-Alt-F7>
// <Ctrl-'>: ⠷: <Ctrl-'>
// <Alt-i>: ⥹: <Alt-i>
// <Ctrl-Alt-z>: ⪊: <Ctrl-Alt-z>
// <Ctrl-Alt-Meta-h>: ⹸: <Ctrl-Alt-Meta-h>

function _testEncode(keystr) {
    var encoded = KeyboardUtils.encodeKeystroke(keystr);
    var decoded = KeyboardUtils.decodeKeystroke(encoded);
    if (keystr !== decoded) {
        console.log(keystr + ": " + encoded + ": " + decoded);
    }
}

for ( var i = 0; i < KeyboardUtils.specialKeys.length; i++) {
    var c = KeyboardUtils.specialKeys[i];
    ["", "Ctrl-", "Alt-", "Shift-", "Meta-", "Ctrl-Alt-", "Ctrl-Shift-", "Ctrl-Meta-", "Alt-Shift-", "Alt-Meta-", "Alt-Meta-Shift-", "Meta-Shift-", "Ctrl-Alt-Shift-", "Ctrl-Alt-Meta-", "Ctrl-Meta-Shift-", "Ctrl-Alt-Meta-Shift-"].forEach(function(u) {
        _testEncode("<" + u + c + ">");
    });
}
for ( var i = 32; i < 256; i++) {
    var c = String.fromCharCode(i);
    ["Ctrl-", "Alt-", "Meta-", "Ctrl-Alt-", "Ctrl-Meta-", "Alt-Meta-", "Ctrl-Alt-Meta-"].forEach(function(u) {
        _testEncode("<" + u + c + ">");
    });
}
var testStrokes = ["<Ctrl-Alt-Meta-m>0<Ctrl-Meta-i>", "ab<Ctrl-Meta-i>", "<Ctrl-Alt-Meta-m>334?", "<Ctrl->>?ee<Alt->>"];
for ( var i = 0; i < testStrokes.length; i++) {
    _testEncode(testStrokes[i]);
}
*/


/***/ },

/***/ "./src/content_scripts/common/runtime.js"
/*!***********************************************!*\
  !*** ./src/content_scripts/common/runtime.js ***!
  \***********************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   RUNTIME: () => (/* binding */ RUNTIME),
/* harmony export */   dispatchSKEvent: () => (/* binding */ dispatchSKEvent),
/* harmony export */   runtime: () => (/* binding */ runtime),
/* harmony export */   setChannelScope: () => (/* binding */ setChannelScope),
/* harmony export */   skChannelScope: () => (/* binding */ skChannelScope),
/* harmony export */   skEventName: () => (/* binding */ skEventName)
/* harmony export */ });
const SK_EVENT_PREFIX = "surfingkeys:";

/*
 * Every channel between SurfingKeys' own pieces is a DOM event on the document the
 * visited page also owns, so a fixed event name would be an open bus: page script
 * could dispatch clipboard:read or feedkeys, and could listen for the api object
 * handed out with defaultSettingsLoaded. The name therefore carries a scope drawn
 * at random per document, which page script has no way to learn.
 *
 * The DOM-event channels only. The frontend iframe (the omnibar, the editor) is
 * reached by no window message a content script sends: page script in the same
 * window could post the same one, and no check on origin or source can tell them
 * apart -- so the top frame calls the relay in uiframe.js directly, and a child
 * frame goes through the background (relayToUiHost / relayToFrame).
 *
 * An extension document keeps the bare name, since several bundles share one --
 * options.html, markdown.html and neovim.html each load content.js next to their
 * own script -- and no page script can run there to abuse it.
 */
function initialChannelScope() {
    try {
        if (document.location.href.startsWith(chrome.runtime.getURL("/"))) {
            return "";
        }
    } catch (e) {
        // No extension APIs reachable from this world, so this is not one of the
        // extension's own pages: draw a scope.
    }
    const bytes = new Uint8Array(16);
    // Not randomUUID: it requires a secure context, and these channels run on
    // plain http pages too.
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

let channelScope = initialChannelScope();

function skEventName(type) {
    return channelScope === "" ? `${SK_EVENT_PREFIX}${type}` : `${SK_EVENT_PREFIX}${channelScope}:${type}`;
}

function skChannelScope() {
    return channelScope;
}

/*
 * Adopt a scope drawn elsewhere. Only the user-script world holding a Chrome MV3
 * user's snippets does this: it shares the document with the content script but not
 * this module's state, so it fetches that scope through the background (see
 * getChannelScope). Nothing in that world may dispatch or listen before it lands.
 */
function setChannelScope(scope) {
    channelScope = scope;
}

function dispatchSKEvent(type, args, target) {
    if (target === undefined) {
        target = document;
    }
    target.dispatchEvent(new CustomEvent(skEventName(type), { 'detail': args }));
}

/**
 * Call background `action` with `args`, the `callback` will be executed with response from background.
 *
 * @param {string} action a background action to be called.
 * @param {object} args the parameters to be passed to the background action.
 * @param {function} callback a function to be executed with the result from the background action.
 *
 * @example
 *
 * RUNTIME('getTabs', {queryInfo: {currentWindow: true}}, response => {
 *   console.log(response);
 * });
 */
function RUNTIME(action, args, callback) {
    var actionsRepeatBackground = ['closeTab', 'nextTab', 'previousTab', 'moveTab', 'reloadTab', 'setZoom', 'closeTabLeft','closeTabRight', 'focusTabByIndex'];
    (args = args || {}).action = action;
    if (actionsRepeatBackground.indexOf(action) !== -1) {
        // if the action can only be repeated in background, pass repeats to background with args,
        // and set RUNTIME.repeats 1, so that it won't be repeated in foreground's _handleMapKey
        args.repeats = RUNTIME.repeats;
        RUNTIME.repeats = 1;
    }
    try {
        args.needResponse = callback !== undefined;
        chrome.runtime.sendMessage(args, callback);
        if (action === 'read') {
            // Registers a handler, so this call makes the calling world a receiving
            // end for background messages from here on (see _listen).
            runtime.on('onTtsEvent', callback);
        }
    } catch (e) {
        dispatchSKEvent("front", ['showPopup', '[runtime exception] ' + e]);
    }
}

const runtime = (function() {
    const self = {
        conf: {
            autoSpeakOnInlineQuery: false,
            lastKeys: "",
            // local part from settings
            blocklistPattern: undefined,
            lurkingPattern: undefined,
            disabledOnActiveElementPattern: undefined,
            smartCase: true,
            caseSensitive: false,
            clickablePat: /(https?:\/\/|thunder:\/\/|magnet:)\S+/ig,
            clickableSelector: "",
            editableSelector: "div.CodeMirror-scroll,div.ace_content",
            cursorAtEndOfInput: true,
            defaultLLMProvider: "ollama",
            defaultSearchEngine: "g",
            defaultVoice: "Daniel",
            // Named system prompts for the LLM chat, switched to with `/agents` or
            // opened straight into with `extra: {agent: "translator"}`. A definition
            // is the prompt itself or an object carrying it under `systemPrompt`:
            // `{translator: "You're a translator…"}`. The name "default" is reserved
            // for the built-in prompt, so an agent defined under it is never used.
            llmAgents: {},
            // These three only ever read the page the user opened the chat on and
            // take no destination, so they have nowhere to send anything and asking
            // about them would be friction on the common case. `search_page` and
            // `list_page_links` are served from the same snapshot as `read_page`
            // and report strictly less of it, so confirming them while the whole
            // page goes unasked would teach the user to approve rather than read.
            // Every other tool reaches beyond that page, so it is confirmed until
            // listed here.
            llmAllowedTools: ["read_page", "search_page", "list_page_links"],
            // How many tabs the LLM chat may hold open at once. Reaching it does not
            // fail a call: the next `open_url` points the OLDEST of those tabs at the
            // new address instead of opening one more, even when the model has not
            // read that page to the end -- so a long conversation costs a bounded
            // number of tabs, and the price of the bound is that a page can be taken
            // away before it was finished with. A tab the user opened is never counted
            // and never taken; one the chat opened and the user then navigated
            // somewhere of their own is likewise never taken, but goes on counting,
            // since it sits on the strip and in the chat's tab group because the chat
            // put it there. llmtools.js `DEFAULT_MAX_LLM_TABS` carries this same number
            // for a setting that is not a number at all.
            llmMaxTabs: 5,
            llmTranslateTarget: "auto",
            editableBodyCare: true,
            enableAutoFocus: true,
            enableEmojiInsertion: false,
            experiment: false,
            focusFirstCandidate: false,
            focusOnSaved: true,
            hintAlign: "center",
            hintExplicit: false,
            hintShiftNonActive: false,
            historyMUOrder: true,
            language: undefined,
            lastQuery: "",
            modeAfterYank: "",
            nextLinkRegex: /(\b(next)\b)|下页|下一页|后页|下頁|下一頁|後頁|>>|»/i,
            digitForRepeat: true,
            omnibarMaxResults: 10,
            omnibarHistoryCacheSize: 100,
            omnibarPosition: "middle",
            omnibarSuggestion: true,
            omnibarSuggestionTimeout: 200,
            omnibarTabsQuery: {},
            pageUrlRegex: [],
            prevLinkRegex: /(\b(prev|previous)\b)|上页|上一页|前页|上頁|上一頁|前頁|<<|«/i,
            repeatThreshold: 9,
            richHintsForKeystroke: 1000,
            scrollFallback: false,
            scrollStepSize: 70,
            showModeStatus: false,
            showProxyInStatusBar: false,
            smartPageBoundary: false,
            smoothScroll: true,
            startToShowEmoji: 2,
            stealFocusOnLoad: true,
            tabIndicesSeparator: "|",
            tabsThreshold: 100,
            verticalTabs: true,
            textAnchorPat: /(^[\n\r\s]*\S{3,}|\b\S{4,})/g,
            ignoredFrameHosts: ["https://tpc.googlesyndication.com"],
            scrollFriction: 0,
            aceKeybindings: "vim",
            caretViewport: null,
            mouseSelectToQuery: [],
            useNeovim: false,
            useLocalMarkdownAPI: true
        },
    }, _handlers = {};
    let _listening = false;

    const getTopURLPromise = new Promise(function(resolve, reject) {
        if (window === top) {
            resolve(window.location.href);
        } else {
            RUNTIME("getTopURL", null, function(rs) {
                resolve(rs.url);
            });
        }
    });

    self.on = function(message, cb) {
        _handlers[message] = cb;
        _listen();
    };
    self.bookMessage = function(message, cb) {
        if (_handlers[message]) {
            return false;
        } else {
            _handlers[message] = cb;
            _listen();
            return true;
        }
    };
    self.releaseMessage = function(message) {
        delete _handlers[message];
    };

    /*
     * Register the listener with the first handler, never before. A listener with no
     * handler is still a receiving end, and every world of a document is dispatched
     * the same message, so a world that returns without calling response closes the
     * reply port for the world that would have answered. The user-script world
     * carrying a Chrome MV3 user's snippets registers no handler at all, yet asks for
     * the channel scope the content script beside it answers -- listening there too
     * loses that answer whenever Chrome dispatches this world first, and without the
     * scope the snippets can reach nothing.
     *
     * Listening is one-way: releaseMessage drops a handler but never the listener.
     * That is only safe because nothing goes back to zero handlers -- the content
     * script keeps getChannelScope for the life of the document.
     */
    function _listen() {
        if (_listening) {
            return;
        }
        _listening = true;
        chrome.runtime.onMessage.addListener(function(msg, sender, response) {
            if (_handlers[msg.subject]) {
                _handlers[msg.subject](msg, sender, response);
            }
        });
    }

    self.getTopURL = function(cb) {
        getTopURLPromise.then(function(url) {
            cb(url);
        });
    };

    self.getCaseSensitive = function(query) {
        return self.conf.caseSensitive || (self.conf.smartCase && /[A-Z]/.test(query));
    };

    return self;
})();




/***/ },

/***/ "./src/content_scripts/common/utils.js"
/*!*********************************************!*\
  !*** ./src/content_scripts/common/utils.js ***!
  \*********************************************/
(__unused_webpack_module, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   aceVimMap: () => (/* binding */ aceVimMap),
/* harmony export */   actionWithSelectionPreserved: () => (/* binding */ actionWithSelectionPreserved),
/* harmony export */   addVimMapKey: () => (/* binding */ addVimMapKey),
/* harmony export */   applyUserSettings: () => (/* binding */ applyUserSettings),
/* harmony export */   attachFaviconToImgSrc: () => (/* binding */ attachFaviconToImgSrc),
/* harmony export */   constructSearchURL: () => (/* binding */ constructSearchURL),
/* harmony export */   createElementWithContent: () => (/* binding */ createElementWithContent),
/* harmony export */   dispatchMouseEvent: () => (/* binding */ dispatchMouseEvent),
/* harmony export */   dispatchSKEvent: () => (/* reexport safe */ _runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent),
/* harmony export */   filterAncestors: () => (/* binding */ filterAncestors),
/* harmony export */   filterInvisibleElements: () => (/* binding */ filterInvisibleElements),
/* harmony export */   filterOverlapElements: () => (/* binding */ filterOverlapElements),
/* harmony export */   flashPressedLink: () => (/* binding */ flashPressedLink),
/* harmony export */   generateQuickGuid: () => (/* binding */ generateQuickGuid),
/* harmony export */   getAnnotations: () => (/* binding */ getAnnotations),
/* harmony export */   getBrowserName: () => (/* binding */ getBrowserName),
/* harmony export */   getClickableElements: () => (/* binding */ getClickableElements),
/* harmony export */   getColor: () => (/* binding */ getColor),
/* harmony export */   getCssSelectorsOfEditable: () => (/* binding */ getCssSelectorsOfEditable),
/* harmony export */   getDocumentOrigin: () => (/* binding */ getDocumentOrigin),
/* harmony export */   getElements: () => (/* binding */ getElements),
/* harmony export */   getExtensionOrigin: () => (/* binding */ getExtensionOrigin),
/* harmony export */   getLargeElements: () => (/* binding */ getLargeElements),
/* harmony export */   getRealEdit: () => (/* binding */ getRealEdit),
/* harmony export */   getRealRect: () => (/* binding */ getRealRect),
/* harmony export */   getTextNodePos: () => (/* binding */ getTextNodePos),
/* harmony export */   getTextNodes: () => (/* binding */ getTextNodes),
/* harmony export */   getTextRect: () => (/* binding */ getTextRect),
/* harmony export */   getVisibleElements: () => (/* binding */ getVisibleElements),
/* harmony export */   getWordUnderCursor: () => (/* binding */ getWordUnderCursor),
/* harmony export */   hashString: () => (/* binding */ hashString),
/* harmony export */   htmlEncode: () => (/* binding */ htmlEncode),
/* harmony export */   httpRequest: () => (/* binding */ httpRequest),
/* harmony export */   initL10n: () => (/* binding */ initL10n),
/* harmony export */   initSKFunctionListener: () => (/* binding */ initSKFunctionListener),
/* harmony export */   isEditable: () => (/* binding */ isEditable),
/* harmony export */   isElementClickable: () => (/* binding */ isElementClickable),
/* harmony export */   isElementDrawn: () => (/* binding */ isElementDrawn),
/* harmony export */   isElementPartiallyInViewport: () => (/* binding */ isElementPartiallyInViewport),
/* harmony export */   isInUIFrame: () => (/* binding */ isInUIFrame),
/* harmony export */   listElements: () => (/* binding */ listElements),
/* harmony export */   llmRequest: () => (/* binding */ llmRequest),
/* harmony export */   locateFocusNode: () => (/* binding */ locateFocusNode),
/* harmony export */   mapInMode: () => (/* binding */ mapInMode),
/* harmony export */   openOmnibar: () => (/* binding */ openOmnibar),
/* harmony export */   parseAnnotation: () => (/* binding */ parseAnnotation),
/* harmony export */   refreshHints: () => (/* binding */ refreshHints),
/* harmony export */   reportIssue: () => (/* binding */ reportIssue),
/* harmony export */   rotateInput: () => (/* binding */ rotateInput),
/* harmony export */   safeDecodeURI: () => (/* binding */ safeDecodeURI),
/* harmony export */   safeDecodeURIComponent: () => (/* binding */ safeDecodeURIComponent),
/* harmony export */   scrollIntoViewIfNeeded: () => (/* binding */ scrollIntoViewIfNeeded),
/* harmony export */   setSanitizedContent: () => (/* binding */ setSanitizedContent),
/* harmony export */   showBanner: () => (/* binding */ showBanner),
/* harmony export */   showPopup: () => (/* binding */ showPopup),
/* harmony export */   tabOpenLink: () => (/* binding */ tabOpenLink),
/* harmony export */   timeStampString: () => (/* binding */ timeStampString),
/* harmony export */   toggleQuote: () => (/* binding */ toggleQuote)
/* harmony export */ });
/* harmony import */ var dompurify__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! dompurify */ "./node_modules/dompurify/dist/purify.es.mjs");
/* harmony import */ var _keyboardUtils__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ./keyboardUtils */ "./src/content_scripts/common/keyboardUtils.js");
/* harmony import */ var _runtime_js__WEBPACK_IMPORTED_MODULE_2__ = __webpack_require__(/*! ./runtime.js */ "./src/content_scripts/common/runtime.js");




const colors = [
    '#4169E1', // Royal Blue
    '#E74C3C', // Bright Red
    '#2ECC71', // Emerald Green
    '#9B59B6', // Amethyst Purple
    '#F39C12', // Orange
    '#16A085', // Teal
    '#E67E22', // Dark Orange
    '#3498DB', // Bright Blue
    '#C0392B', // Dark Red
    '#27AE60', // Forest Green
    '#8E44AD', // Wisteria Purple
    '#D35400', // Pumpkin Orange
    '#2980B9', // Ocean Blue
    '#FF5733', // Coral Red
    '#1ABC9C', // Turquoise
    '#8B008B', // Dark Magenta
    '#F1C40F', // Yellow
    '#008080', // Dark Teal
    '#FF8C00', // Dark Orange
    '#4682B4', // Steel Blue
    '#8B0000', // Dark Red
    '#32CD32', // Lime Green
    '#9932CC', // Dark Orchid
    '#FF4500', // Orange Red
    '#1E90FF', // Dodger Blue
    '#DC143C', // Crimson
    '#20B2AA', // Light Sea Green
    '#BA55D3', // Medium Orchid
    '#DAA520', // Goldenrod
    '#008B8B', // Dark Cyan
    '#CD853F', // Peru
    '#6495ED', // Cornflower Blue
    '#B22222', // Fire Brick
    '#3CB371', // Medium Sea Green
    '#9370DB', // Medium Purple
    '#A0522D', // Sienna
    '#87CEEB', // Sky Blue
    '#CD5C5C', // Indian Red
    '#48D1CC', // Medium Turquoise
    '#DDA0DD', // Plum
    '#FFD700', // Gold
    '#5F9EA0', // Cadet Blue
    '#FFA07A', // Light Salmon
    '#00BFFF', // Deep Sky Blue
    '#8B4513', // Saddle Brown
    '#90EE90', // Light Green
    '#FF69B4', // Hot Pink
    '#D2691E', // Chocolate
    '#B0C4DE', // Light Steel Blue
    '#FA8072', // Salmon
    '#66CDAA', // Medium Aquamarine
    '#DB7093', // Pale Violet Red
    '#FF8C69', // Salmon Pink
    '#556B2F', // Dark Olive Green
    '#FF7F50', // Coral
    '#2E8B57', // Sea Green
    '#9400D3', // Dark Violet
    '#B8860B', // Dark Goldenrod
    '#FF6347', // Tomato
    '#40E0D0', // Turquoise
    '#DA70D6', // Orchid
    '#BDB76B', // Dark Khaki
    '#F4A460', // Sandy Brown
    '#87CEFA', // Light Sky Blue
    '#98FB98', // Pale Green
    '#C71585', // Medium Violet Red
    '#B0E0E6', // Powder Blue
    '#F08080', // Light Coral
    '#7FFFD4', // Aquamarine
    '#FFA500', // Orange
    '#FF6B6B', // Light Red
    '#00CED1', // Dark Turquoise
    '#E9967A', // Dark Salmon
    '#4B0082', // Indigo
    '#7B68EE', // Medium Slate Blue
    '#6A5ACD', // Slate Blue
    '#483D8B', // Dark Slate Blue
    '#5D478B', // Medium Purple 4
    '#8A2BE2', // Blue Violet
    '#7EC0EE', // Sky Blue 2
    '#009ACD', // Deep Sky Blue 3
    '#00868B', // Turquoise 4
    '#00C78C', // Medium Spring Green
    '#00CD66', // Spring Green 3
    '#66CD00', // Chartreuse 3
    '#CDCD00', // Yellow 3
    '#CD9B1D', // Goldenrod 3
    '#CD6600', // Dark Orange 3
    '#CD4F39', // Tomato 3
    '#CD3278', // Violet Red 3
    '#CD3333', // Brown 3
    '#8B4789', // Orchid 4
    '#8B8B00', // Yellow 4
    '#8B7355', // Rosy Brown 4
    '#8B636C', // Pink 4
    '#2F4F4F', // Dark Slate Gray
    '#FF1493', // Deep Pink
    '#800080', // Purple
    '#708090', // Slate Gray
    '#6B8E23'  // Olive Drab
];
function getColor(i) {
    return colors[i];
}

/**
 * Map the key sequence `lhs` to `rhs` for mode `ctx` in ACE editor.
 *
 * @param {string} lhs a key sequence to replace
 * @param {string} rhs a key sequence to be replaced
 * @param {string} ctx a mode such as `insert`, `normal`.
 *
 * @example aceVimMap('J', ':bn', 'normal');
 */
function aceVimMap(lhs, rhs, ctx) {
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['addVimMap', lhs, rhs, ctx]);
}

/**
 * Add map key in ACE editor.
 *
 * @param {object} objects multiple objects to define key map in ACE, see more from [ace/keyboard/vim.js](https://github.com/ajaxorg/ace/blob/ec450c03b51aba3724cf90bb133708078d1f3de6/lib/ace/keyboard/vim.js#L927-L1099)
 *
 * @example
 * addVimMapKey(
 *     {
 *         keys: 'n',
 *         type: 'motion',
 *         motion: 'moveByCharacters',
 *         motionArgs: {
 *             forward: false
 *         }
 *     },
 *
 *     {
 *         keys: 'e',
 *         type: 'motion',
 *         motion: 'moveByLines',
 *         motionArgs: {
 *             forward: true,
 *             linewise: true
 *         }
 *     }
 * );
 */
function addVimMapKey() {
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['addVimKeyMap', Array.from(arguments)]);
}

function isEmptyObject(obj) {
    for (var name in obj) {
        return false;
    }
    return true;
}

function applyUserSettings(delta) {
    if (delta.error !== "") {
        if (window === top) {
            showPopup("[SurfingKeys] Error found in settings: " + delta.error);
        } else {
            console.log("[SurfingKeys] Error found in settings({0}): {1}".format(window.location.href, delta.error));
        }
    }
    if (!isEmptyObject(delta.settings)) {
        (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['applySettingsFromSnippets', delta.settings]);
    }
}

/**
 * Get current browser name
 * @returns {string} "Chrome" | "Firefox" | "Safari"
 *
 */
function getBrowserName() {
    if (window.navigator.userAgent.indexOf("Chrome") !== -1) {
        return "Chrome";
    } else if (window.navigator.vendor.indexOf("Apple Computer, Inc.") === 0) {
        let isIOS = /iPad|iPhone|iPod/.test(navigator.platform)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        return isIOS ? "Safari-iOS" : "Safari";
    } else if (window.navigator.userAgent.indexOf("Firefox") !== -1) {
        return "Firefox";
    }
    return "Chrome";
}

function isInUIFrame() {
    return window !== top && document.location.href.indexOf(chrome.runtime.getURL("/")) === 0;
}

function timeStampString(t) {
    var dt = new Date();
    dt.setTime(t);
    return dt.toLocaleString();
}

function getDocumentOrigin() {
    // https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage
    // Lastly, posting a message to a page at a file: URL currently requires that the targetOrigin argument be "*".
    // file:// cannot be used as a security restriction; this restriction may be modified in the future.
    // Firefox provides window.origin instead of document.origin.
    var origin = window.location.origin ? window.location.origin : "*";
    if (origin === "file://" || origin === "null") {
        origin = "*";
    }
    return origin;
}

/*
 * The `event.origin` of a message an extension page posts. Cut from getURL rather
 * than read from `new URL(...).origin`: by the URL standard a scheme that is not
 * http(s), ws(s), ftp or file has the opaque origin "null", so
 * moz-extension:// and safari-web-extension:// URLs come back as "null" -- and a
 * check against that would take every sandboxed frame for an extension page.
 */
function getExtensionOrigin() {
    return chrome.runtime.getURL("/").replace(/\/$/, "");
}

function generateQuickGuid() {
    return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

function listElements(root, whatToShow, filter) {
    const elms = [];
    let currentNode;
    const nodeIterator = document.createNodeIterator(
        root,
        whatToShow,
        null
    );

    while (currentNode = nodeIterator.nextNode()) {
        filter(currentNode) && elms.push(currentNode);

        if (currentNode.shadowRoot) {
            elms.push(...listElements(currentNode.shadowRoot, whatToShow, filter));
        }
    }

    return elms;
}

function isElementVisible(elm) {
    return elm.offsetHeight > 0 && elm.offsetWidth > 0;
}

function isElementClickable(e) {
    var cssSelector = "a, button, select, input, textarea, summary, *[onclick], *[contenteditable=true], *.jfk-button, *.goog-flat-menu-button, *[role=button], *[role=link], *[role=menuitem], *[role=option], *[role=switch], *[role=tab], *[role=checkbox], *[role=combobox], *[role=menuitemcheckbox], *[role=menuitemradio]";
    if (_runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.clickableSelector.length) {
        cssSelector += ", " + _runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.clickableSelector;
    }

    return e.matches(cssSelector)
        || getComputedStyle(e).cursor === "pointer"
        || getComputedStyle(e).cursor.substr(0, 4) === "url("
        || e.closest("a, *[onclick], *[contenteditable=true], *.jfk-button, *.goog-flat-menu-button") !== null;
}

/**
 * Show message in banner.
 *
 * @param {string} msg the message to be displayed in banner.
 * @param {number} [timeout=1600] milliseconds after which the banner will disappear.
 * @name Front.showBanner
 *
 * @example
 * Front.showBanner(window.location.href);
 */
function showBanner(msg, timeout) {
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['showBanner', msg, timeout])
}

/**
 * Show message in popup.
 *
 * @param {string} msg the message to be displayed in popup.
 * @name Front.showPopup
 *
 * @example
 * Front.showPopup(window.location.href);
 */
function showPopup(msg) {
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['showPopup', msg])
}

/**
 * Send a chat request to the configured LLM provider and stream the response.
 *
 * @param {object[]} messages the messages array, with the first one as the system prompt.
 * @param {function} onChunk a callback on each response chunk.
 * @param {function} [onDone] a callback when the response completes.
 * @returns {boolean} whether the request was started, false if another request is in progress.
 */
function llmRequest(messages, onChunk, onDone) {
    if (_runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.bookMessage('llmResponse', (resp) => {
        if (resp.chunk) {
            onChunk(resp.chunk);
        } else if (resp.done) {
            _runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.releaseMessage('llmResponse');
            onDone && onDone(resp.message);
        }
    })) {
        (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.RUNTIME)("llmRequest", {messages, provider: _runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.defaultLLMProvider});
        return true;
    }
    return false;
}

function openOmnibar(args) {
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['openOmnibar', args])
}

function initSKFunctionListener(name, interfaces, capture) {
    const callbacks = {};

    const opts = capture ? {capture: true} : {};
    document.addEventListener((0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.skEventName)(name), function(evt) {
        let args = evt.detail;
        const fk = args.shift();
        if (capture) {
            // restore the un-serializable node from evt.target into the "__EVENT_TARGET__" placeholder
            if (args.length > 0 && args[0].constructor.name === "Array" && args[0][0] === "__EVENT_TARGET__") {
                args[0][0] = evt.target;
            } else if (args.length > 0 && args[0] === "__EVENT_TARGET__") {
                args[0] = evt.target;
            } else {
                args.push(evt.target);
            }
        }

        if (callbacks.hasOwnProperty(fk)) {
            callbacks[fk](...args);
            delete callbacks[fk];
        } if (interfaces.hasOwnProperty(fk)) {
            interfaces[fk](...args);
        }
    }, opts);

    return callbacks;
}

function dispatchMouseEvent(element, events, modifiers) {
    events.forEach(function(eventName) {
        const event = new MouseEvent(eventName, {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: window,
            ctrlKey: modifiers.ctrlKey,
            altKey: modifiers.altKey,
            shiftKey: modifiers.shiftKey,
            metaKey: modifiers.metaKey
        });
        element.dispatchEvent(event);
    });
}

function getRealEdit(event) {
    var rt = event ? event.target : document.activeElement;
    // on some pages like chrome://history/, input is in shadowRoot of several other recursive shadowRoots.
    while (rt && rt.shadowRoot) {
        if (rt.shadowRoot.activeElement) {
            rt = rt.shadowRoot.activeElement;
        } else if (rt.shadowRoot.querySelector('input, textarea, select')) {
            rt = rt.shadowRoot.querySelector('input, textarea, select');
            break;
        } else {
            break;
        }
    }
    if (rt === window) {
        rt = document.body;
    }
    return rt;
}

function toggleQuote() {
    var elm = getRealEdit(), val = elm.value;
    if (val.match(/^"|"$/)) {
        elm.value = val.replace(/^"?(.*?)"?$/, '$1');
    } else {
        elm.value = '"' + val + '"';
    }
}

function isEditable(element) {
    // Such as the cursor in GitHub's code view: nothing can be typed there.
    if (element && /^(input|textarea)$/.test(element.localName)
        && (element.readOnly || element.getAttribute('aria-readonly') === 'true')) {
        return false;
    }
    return element
        && !element.disabled && (element.localName === 'textarea'
        || element.localName === 'select'
        || element.isContentEditable
        || (element.ownerDocument || element).designMode === 'on'
        || (element.matches && element.matches(_runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.editableSelector))
        || (element.localName === 'input' && /^(?!button|checkbox|file|hidden|image|radio|reset|submit)/i.test(element.type)));
}

function parseQueryString(query) {
    var params = {};
    if (query.length) {
        var parts = query.split('&');
        for (var i = 0, ii = parts.length; i < ii; ++i) {
            var param = parts[i].split('=');
            var key = param[0].toLowerCase();
            var value = param.length > 1 ? param[1] : null;
            params[decodeURIComponent(key)] = decodeURIComponent(value);
        }
    }
    return params;
}

function reportIssue(title, description) {
    title = encodeURIComponent(title);
    description = "%23%23+Error+details%0A%0A{0}%0A%0ASurfingKeys%3A+{1}%0A%0AChrome%3A+{2}%0A%0AURL%3A+{3}%0A%0A%23%23+Context%0A%0A%2A%2APlease+replace+this+with+a+description+of+how+you+were+using+SurfingKeys.%2A%2A".format(encodeURIComponent(description), chrome.runtime.getManifest().version, encodeURIComponent(navigator.userAgent), encodeURIComponent(window.location.href));
    var error = '<h2>Uh-oh! The SurfingKeys extension encountered a bug.</h2> <p>Please click <a href="https://github.com/brookhong/Surfingkeys/issues/new?title={0}&body={1}" target=_blank>here</a> to start filing a new issue, append a description of how you were using SurfingKeys before this message appeared, then submit it.  Thanks for your help!</p>'.format(title, description);

    showPopup(error);
}

function scrollIntoViewIfNeeded(elm, ignoreSize) {
    if (elm.scrollIntoViewIfNeeded) {
        elm.scrollIntoViewIfNeeded();
    } else if (!isElementPartiallyInViewport(elm, ignoreSize)) {
        elm.scrollIntoView();
    }
}

function isElementDrawn(e, rect) {
    var min = isEditable(e) ? 1 : 4;
    rect = rect || e.getBoundingClientRect();
    return rect.width > min && rect.height > min && (parseFloat(getComputedStyle(e).opacity) > 0.1 || e.tagName == "INPUT" && e.type != "text");
}

/**
 * Check whether an element is in viewport.
 *
 * @param {Element} el the element to be checked.
 * @param {boolean} [ignoreSize=false] whether to ignore size of the element, otherwise the element must be with size 4*4.
 * @returns {boolean}
 *
 */
function isElementPartiallyInViewport(el, ignoreSize) {
    var rect = el.getBoundingClientRect();
    var windowHeight = (window.innerHeight || document.documentElement.clientHeight);
    var windowWidth = (window.innerWidth || document.documentElement.clientWidth);

    return (ignoreSize || isElementDrawn(el, rect))
        && (rect.top < windowHeight) && (rect.bottom > 0)
        && (rect.left < windowWidth) && (rect.right > 0);
}

function getVisibleElements(filter) {
    var all = Array.from(document.documentElement.getElementsByTagName("*"));
    var visibleElements = [];
    for (var i = 0; i < all.length; i++) {
        var e = all[i];
        // include elements in a shadowRoot.
        if (e.shadowRoot) {
            var cc = e.shadowRoot.querySelectorAll('*');
            for (var j = 0; j < cc.length; j++) {
                all.push(cc[j]);
            }
        }
        var rect = e.getBoundingClientRect();
        if ( (rect.top <= window.innerHeight) && (rect.bottom >= 0)
            && (rect.left <= window.innerWidth) && (rect.right >= 0)
            && rect.height > 0
            && getComputedStyle(e).visibility !== 'hidden'
        ) {
            filter(e, visibleElements);
        }
    }
    return visibleElements;
}

/**
 * Get large elements that are currently visible in the viewport.
 * A large element is defined as one that takes up a significant portion of the viewport.
 *
 * @param {number} [minWidth=0.3] Minimum width as a fraction of viewport width (0.0 to 1.0)
 * @param {number} [minHeight=0.3] Minimum height as a fraction of viewport height (0.0 to 1.0)
 * @returns {Array<Element>} Array of large visible elements
 *
 * @example
 * // Get elements that are at least 30% of viewport dimensions
 * var largeElements = getLargeElements();
 *
 * // Get elements that are at least 50% of viewport dimensions
 * var veryLargeElements = getLargeElements(0.5, 0.5);
 */
function getLargeElements(minWidth = 0.3, minHeight = 0.3) {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const minWidthPx = viewportWidth * minWidth;
    const minHeightPx = viewportHeight * minHeight;

    let lastRect = new DOMRect(0, 0, 0, 0);
    let elements = getVisibleElements((element, visibleElements) => {
        if (element === document.body) return;
        const rect = element.getBoundingClientRect();
        const tolerance = 16;
        if (Math.abs(rect.x - lastRect.x) < tolerance
            && Math.abs(rect.y - lastRect.y) < tolerance
            && Math.abs(rect.width - lastRect.width) < tolerance
            && Math.abs(rect.height - lastRect.height) < tolerance) {
            return;
        }
        if (Math.abs(viewportWidth - rect.width) < 4
            && Math.abs(viewportHeight - rect.height) < 4) {
            return;
        }
        if (rect.width < minWidthPx && rect.height < minHeightPx) return;
        if ((rect.width / viewportWidth) * (rect.height / viewportHeight) < minWidth * minHeight / 6) return;
        const style = getComputedStyle(element);
        if (style.opacity > 0.1 && style.visibility !== 'hidden' && style.display !== 'none') {
            visibleElements.push(element);
            lastRect = rect;
        }
    });
    return elements;
}

function actionWithSelectionPreserved(cb) {
    var selection = document.getSelection();
    var pos = [selection.type, selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];

    var dt = document.scrollingElement.scrollTop;

    cb(selection);

    document.scrollingElement.scrollTop = dt;

    if (pos[0] === "None") {
        selection.empty();
    } else if (pos[0] === "Caret") {
        selection.setPosition(pos[3], pos[4]);
    } else if (pos[0] === "Range") {
        selection.setPosition(pos[1], pos[2]);
        selection.extend(pos[3], pos[4]);
    }
}

function filterAncestors(elements) {
    if (elements.length === 0) {
        return elements;
    }

    // filter out element which has its children covered
    var result = [];
    elements.forEach(function(e, i) {
        if (isExplicitlyRequested(e)) {
            result.push(e);
        } else {
            for (var j = 0; j < result.length; j++) {
                if (result[j].contains(e)) {
                    if (result[j].tagName !== 'A' || !result[j].href) {
                        result[j] = e;
                    }
                    return;
                } else if (result[j].shadowRoot && result[j].shadowRoot.contains(e)) {
                    // skip child from shadowRoot of a selected element.
                    return;
                } else if (e.contains(result[j])) {
                    console.log("skip: ", e, result[j]);
                    return;
                }
            }
            result.push(e);
        }
    });

    return result;
}

/**
 * Merge the fragment rects of an inline element into lines, and return the widest one.
 *
 * A fragment is not a line: text broken up by comment nodes puts several fragments on
 * one line, any of which may be a single character too small to be hintable. Only the
 * rects sharing a top belong to the same line, which holds here because every fragment
 * is text in one computed style.
 *
 * The widest line is the full-measure line of a wrapped element rather than a short tail
 * at either end. The element's bounding box cannot stand in for it: when the element
 * wraps, that box also covers content the element does not, so its center point hits
 * something else.
 */
function widestLineRect(rects) {
    var lines = [];
    Array.from(rects).forEach(function(r) {
        var line = lines.find(function(l) { return Math.abs(l.top - r.top) < 1; });
        if (line) {
            line.left = Math.min(line.left, r.left);
            line.right = Math.max(line.right, r.right);
            line.bottom = Math.max(line.bottom, r.bottom);
        } else {
            lines.push({top: r.top, bottom: r.bottom, left: r.left, right: r.right});
        }
    });

    var widest = lines.reduce(function(a, b) {
        return b.right - b.left > a.right - a.left ? b : a;
    });
    return new DOMRect(widest.left, widest.top, widest.right - widest.left, widest.bottom - widest.top);
}

function getRealRect(elm) {
    if (elm.childElementCount === 0) {
        var r = elm.getClientRects();
        if (r.length > 1) {
            return widestLineRect(r);
        } else {
            return elm.getBoundingClientRect();
        }
    } else if (elm.childElementCount === 1 && elm.firstElementChild.textContent) {
        var r = elm.firstElementChild.getBoundingClientRect();
        if (r.width < 4 || r.height < 4) {
            r = elm.getBoundingClientRect();
        }
        return r;
    } else {
        return elm.getBoundingClientRect();
    }
}

function isExplicitlyRequested(element) {
    return _runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.clickableSelector &&
        element.matches(_runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.clickableSelector);
}

function filterOverlapElements(elements) {
    // filter out tiny elements
    elements = elements.filter(function(e) {
        var be = getRealRect(e);
        if (e.disabled || e.readOnly || !isElementDrawn(e, be)) {
            return false;
        } else if (e.matches("input, textarea, select, form")
            || e.contentEditable === "true" || isExplicitlyRequested(e)) {
            return true;
        } else {
            var el = e.getRootNode().elementFromPoint(be.left + be.width/2, be.top + be.height/2);
            return !el || el.shadowRoot && (el.childElementCount === 0 || el.shadowRoot.contains(e)) || el.contains(e) || e.contains(el);
        }
    });

    return filterAncestors(elements);
}

/**
 * Get all clickable elements. SurfingKeys has its own logic to identify clickable elements, such as a `HTMLAnchorElement` or elements with cursor as pointer. This function provides two parameters to identify those clickable elements that SurfingKeys failed to identify.
 *
 * @param {string} selectorString extra css selector of those clickable elements.
 * @param {regex} pattern a regular expression that matches text of the clickable elements.
 * @returns {array} array of clickable elements.
 *
 * @example
 * var elms = getClickableElements("[rel=link]", /click this/);
 */
function getClickableElements(selectorString, pattern) {
    var nodes = listElements(document.body, NodeFilter.SHOW_ELEMENT, function(n) {
        return n.offsetHeight && n.offsetWidth
            && getComputedStyle(n).cursor === "pointer"
            && (n.matches(selectorString)
                || pattern && (
                    pattern.test(n.textContent)
                    || pattern.test(n.getAttribute('aria-label')))
            );
    });
    return filterOverlapElements(nodes);
}

function getTextNodes(root, pattern, flag) {
    var skip_tags = ['script', 'style', 'noscript', 'surfingkeys_mark'];
    var treeWalker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT, {
            acceptNode: function(node) {
                if (!node.data.trim() || !node.parentNode.offsetParent || skip_tags.indexOf(node.parentNode.localName.toLowerCase()) !== -1 || !pattern.test(node.data)) {
                    // node changed, reset pattern.lastIndex
                    pattern.lastIndex = 0;
                    return NodeFilter.FILTER_REJECT;
                }
                var br = node.parentNode.getBoundingClientRect();
                if (br.width < 4 || br.height < 4) {
                    return NodeFilter.FILTER_REJECT;
                }
                return NodeFilter.FILTER_ACCEPT;
            }
        }, false);

    var nodes = [];
    if (flag === 1) {
        nodes.push(treeWalker.firstChild());
    } else if (flag === -1) {
        nodes.push(treeWalker.lastChild());
    } else if (flag === 0) {
        return treeWalker;
    } else if (flag === 2) {
        while (treeWalker.nextNode()) nodes.push(treeWalker.currentNode.parentNode);
    } else {
        while (treeWalker.nextNode()) nodes.push(treeWalker.currentNode);
    }
    return nodes;
}

function getTextNodePos(node, offset, length) {
    var selection = document.getSelection();
    selection.setBaseAndExtent(node, offset, node, length ? (offset + length) : node.data.length);
    var br = selection.rangeCount > 0 ? selection.getRangeAt(0).getClientRects()[0] : null;
    var pos = {
        left: -1,
        top: -1
    };
    if (br && br.height > 0 && br.width > 0) {
        pos.left = br.left;
        pos.top = br.top;
        pos.width = br.width;
        pos.height = br.height;
    }
    return pos;
}

var _focusedRange = document.createRange();
function getTextRect() {
    let rects = [];
    try {
        let start = arguments[1];
        while (rects.length === 0 && start >= 0) {
            _focusedRange.setStart(arguments[0], start);
            if (arguments.length > 3) {
                _focusedRange.setEnd(arguments[2], arguments[3]);
            } else if (arguments.length > 2) {
                _focusedRange.setEnd(arguments[0], arguments[2]);
            } else {
                _focusedRange.setEnd(arguments[0], arguments[1]);
            }
            rects = _focusedRange.getClientRects();
            start --;
        }
    } catch (e) {
        return [];
    }
    return rects;
}

function locateFocusNode(selection) {
    let se = selection.focusNode.parentElement
    scrollIntoViewIfNeeded(se, true);
    var r = getTextRect(selection.focusNode, selection.focusOffset)[0];
    if (!r) {
        r = selection.focusNode.getBoundingClientRect();
    }
    if (r) {
        r = {
            left: r.left,
            top: r.top,
            width: r.width,
            height: r.height
        };
        if (r.left < 0 || r.left >= window.innerWidth) {
            se.scrollLeft += r.left - window.innerWidth / 2;
            r.left = window.innerWidth / 2;
        }
        if (r.top < 0 || r.top >= window.innerHeight) {
            se.scrollTop += r.top - window.innerHeight / 2;
            r.top = window.innerHeight / 2;
        }
        return r;
    }
    return null;
}

function getNearestWord(text, offset) {
    var ret = [0, text.length];
    var nonWord = /\W/;
    if (offset < 0) {
        offset = 0;
    } else if (offset >= text.length) {
        offset = text.length - 1;
    }
    var found = true;
    if (nonWord.test(text[offset])) {
        var delta = 0;
        found = false;
        while (!found && (offset > delta || (offset + delta) < text.length)) {
            delta++;
            found = ((offset - delta) >= 0 && !nonWord.test(text[offset - delta])) || ((offset + delta) < text.length && !nonWord.test(text[offset + delta]));
        }
        offset = ((offset - delta) >= 0 && !nonWord.test(text[offset - delta])) ? (offset - delta) : (offset + delta);
    }
    if (found) {
        var start = offset,
            end = offset;
        while (start >= 0 && !nonWord.test(text[start])) {
            start--;
        }
        while (end < text.length && !nonWord.test(text[end])) {
            end++;
        }
        ret = [start + 1, end - start - 1];
    }
    return ret;
}

var _clickPos = null;
document.addEventListener('mousedown', event => {
    _clickPos = [event.clientX, event.clientY];
});
function getWordUnderCursor(mouseCursor) {
    var selection = document.getSelection();
    if (selection.focusNode && selection.focusNode.textContent) {
        var range = getNearestWord(selection.focusNode.textContent, selection.focusOffset);
        var selRect = getTextRect(selection.focusNode, range[0], range[0] + range[1])[0];
        var word = selection.focusNode.textContent.substr(range[0], range[1]);
        if (selRect && word) {
            if (!mouseCursor || _clickPos && selRect.has(_clickPos[0], _clickPos[1], 0, 0)) {
                return word.trim();
            }
        }
    }
    return null;
}

DOMRect.prototype.has = function (x, y, ex, ey) {
    // allow some errors of x and y as ex and ey respectively.
    return (y > this.top - ey && y < this.bottom + ey
        && x > this.left - ex && x < this.right + ex);
};

function initL10n(cb) {
    const lang = _runtime_js__WEBPACK_IMPORTED_MODULE_2__.runtime.conf.language || window.navigator.language;
    if (lang === "en-US") {
        cb(function(str) {
            return str;
        });
    } else {
        fetch(chrome.runtime.getURL("pages/l10n.json")).then(function(res) {
            return res.json();
        }).then(function(l10n) {
            if (typeof(l10n[lang]) === "object") {
                l10n = l10n[lang];
                cb(function(str) {
                    return l10n[str] ? l10n[str] : str;
                });
            } else {
                cb(function(str) {
                    return str;
                });
            }
        });
    }
}

String.prototype.format = function() {
    var formatted = this;
    for (var i = 0; i < arguments.length; i++) {
        var regexp = new RegExp('\\{' + i + '\\}', 'gi');
        formatted = formatted.replace(regexp, arguments[i]);
    }
    return formatted;
};

String.prototype.reverse = function() {
    return this.split("").reverse().join("");
};

RegExp.prototype.toJSON = function() {
    return {source: this.source, flags: this.flags};
};

if (!Array.prototype.flatMap) {
    Array.prototype.flatMap = function(lambda) {
        return Array.prototype.concat.apply([], this.map(lambda));
    };
}

function parseAnnotation(ag) {
    let an = ag.annotation;
    if (an.constructor.name === "String") {
        // for parameterized annotations such as ["#6Search selected with {0}", "Google"]
        an = [an];
    }
    const annotations = an[0].match(/^#(\d+)(.*)/);
    if (annotations !== null) {
        ag.feature_group = parseInt(annotations[1]);
        an[0] = annotations[2];
    }
    // first element must not be ""
    ag.annotation = an[0].length === 0 ? "" : an;
    return ag;
}

function mapInMode(mode, nks, oks, new_annotation) {
    oks = _keyboardUtils__WEBPACK_IMPORTED_MODULE_1__["default"].encodeKeystroke(oks);
    var old_map = mode.mappings.find(oks);
    if (old_map) {
        nks = _keyboardUtils__WEBPACK_IMPORTED_MODULE_1__["default"].encodeKeystroke(nks);
        mode.mappings.remove(nks);
        // meta.word need to be new
        var meta = Object.assign({}, old_map.meta);
        if (new_annotation) {
            meta = Object.assign(meta, parseAnnotation({ annotation: new_annotation }));
        }
        mode.mappings.add(nks, meta);
        if (!isInUIFrame()) {
            (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['addMapkey', mode.name, nks, oks]);
        }
    }
    return old_map;
}

function getAnnotations(mappings) {
    return mappings.getWords().map(function(w) {
        var meta = mappings.find(w).meta;
        return {
            word: w,
            feature_group: meta.feature_group,
            annotation: meta.annotation
        };
    }).filter(function(m) {
        return m.annotation && m.annotation.length > 0;
    });
}

function constructSearchURL(se, word) {
    if (se.indexOf("{0}") > 0) {
        return se.format(word);
    } else if (se.indexOf("%s") > 0) {
        return se.replace("%s", word)
    } else {
        return se + word;
    }
}

/**
 * Open links in new tabs.
 *
 * @param {string} str links to be opened, the links should be split by `\n` if there are more than one.
 * @param {number} [simultaneousness=5] how many tabs will be opened simultaneously, the rest will be queued and opened later whenever a tab is closed.
 *
 * @example tabOpenLink('https://github.com/brookhong/Surfingkeys')
 */
function tabOpenLink(str, simultaneousness) {
    simultaneousness = simultaneousness || 5;

    var urls;
    if (str.constructor.name === "Array") {
        urls = str;
    } else if (str instanceof NodeList) {
        urls = Array.from(str).map(function(n) {
            return n.href;
        });
    } else {
        urls = str.trim().split('\n');
    }

    urls = urls.map(function(u) {
        return u.trim();
    }).filter(function(u) {
        return u.length > 0;
    });

    if (urls.length > simultaneousness) {
        (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.dispatchSKEvent)("front", ['showDialog', `Do you really want to open all these ${urls.length} links?`, () => {
            // open the first batch links immediately
            urls.slice(0, simultaneousness).forEach(function(url) {
                (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.RUNTIME)("openLink", {
                    tab: {
                        tabbed: true
                    },
                    url: url
                });
            });
            // queue the left for later opening when there is one tab closed.
            (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.RUNTIME)("queueURLs", {
                urls: urls.slice(simultaneousness)
            });
        }]);
    } else {
        urls.forEach(function(url) {
            (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.RUNTIME)("openLink", {
                tab: {
                    tabbed: true
                },
                url: url
            });
        });
    }
}
////////////////////////////////////////////////////////////////////////////////

function getElements(selectorString) {
    return listElements(document.body, NodeFilter.SHOW_ELEMENT, function(n) {
        return n.offsetHeight && n.offsetWidth && n.matches(selectorString);
    });
}

function filterInvisibleElements(nodes) {
    return nodes.filter(function(n) {
        return n.offsetHeight && n.offsetWidth
            && !n.getAttribute('disabled') && isElementPartiallyInViewport(n)
            && getComputedStyle(n).visibility !== 'hidden';
    });
}

function setSanitizedContent(elm, str) {
    elm.innerHTML = dompurify__WEBPACK_IMPORTED_MODULE_0__["default"].sanitize(str);
}

function createElementWithContent(tag, content, attributes) {
    var elm = document.createElement(tag);
    if (content) {
        setSanitizedContent(elm, content);
    }

    if (attributes) {
        for (var attr in attributes) {
            elm.setAttribute(attr, attributes[attr]);
        }
    }

    return elm;
}

var _divForHtmlEncoder = document.createElement("div");
function htmlEncode(str) {
    _divForHtmlEncoder.innerText = str;
    return _divForHtmlEncoder.innerHTML;
}

HTMLElement.prototype.one = function (evt, handler) {
    function _onceHandler() {
        handler.call(this);
        this.removeEventListener(evt, _onceHandler);
    }
    this.addEventListener(evt, _onceHandler);
};

HTMLElement.prototype.show = function () {
    this.style.display = "";
};

HTMLElement.prototype.hide = function () {
    this.style.display = "none";
};

HTMLElement.prototype.removeAttributes = function () {
    while (this.attributes.length > 0) {
        this.removeAttribute(this.attributes[0].name);
    }
};
HTMLElement.prototype.containsWithShadow = function (e) {
    const roots = [this];
    while (roots.length) {
        const root = roots.shift();
        if (root.contains(e)) {
            return true;
        }
        roots.push(...root.children);
        if (root.shadowRoot) {
            if (root.shadowRoot.contains(e)) {
                return true;
            }
            roots.push(...root.shadowRoot.children);
        }
    }
    return false;
};

NodeList.prototype.remove = function() {
    this.forEach(function(node) {
        node.remove();
    });
};
NodeList.prototype.show = function() {
    this.forEach(function(node) {
        node.show();
    });
};
NodeList.prototype.hide = function() {
    this.forEach(function(node) {
        node.hide();
    });
};

function httpRequest(args, onSuccess) {
    args.method = "get";
    (0,_runtime_js__WEBPACK_IMPORTED_MODULE_2__.RUNTIME)("request", args, onSuccess);
}

const flashElem = createElementWithContent('div', '', {style: "position: fixed; box-shadow: 0px 0px 4px 2px #63b2ff; background: transparent; z-index: 2140000000"});
function flashPressedLink(link, cb) {
    var rect = getRealRect(link);
    flashElem.style.left = rect.left + 'px';
    flashElem.style.top = rect.top + 'px';
    flashElem.style.width = rect.width + 'px';
    flashElem.style.height = rect.height + 'px';
    document.body.appendChild(flashElem);

    setTimeout(() => {
        flashElem.remove();
        cb();
    }, 100);
}

function safeDecodeURI(url) {
    try {
        return decodeURI(url);
    } catch (e) {
        return url;
    }
}

function safeDecodeURIComponent(url) {
    try {
        return decodeURIComponent(url);
    } catch (e) {
        return url;
    }
}

function getCssSelectorsOfEditable() {
    return "input:not([type=submit]), textarea, *[contenteditable=true], *[role=textbox], select, div.ace_cursor";
}

function refreshHints(hints, pressedKeys) {
    const result = {candidates: 0};
    if (pressedKeys.length > 0) {
        for (const hint of hints) {
            const label = hint.label;
            if (pressedKeys === label) {
                result.matched = hint.link;
                break;
            } else if (label.indexOf(pressedKeys) === 0) {
                hint.style.opacity = 1;
                setSanitizedContent(hint, `<span style="opacity: 0.2;">${pressedKeys}</span>` + label.substr(pressedKeys.length));
                result.candidates ++;
            } else {
                hint.style.opacity = 0;
            }
        }
    } else {
        if (hints.length === 1) {
            result.matched = hints[0].link;
        } else {
            for (const hint of hints) {
                hint.style.opacity = 1;
                setSanitizedContent(hint, hint.label);
            }
            result.candidates = hints.length;
        }
    }
    return result;
}

function rotateInput(inputs, backward, curr, str) {
    let list = inputs;
    if (str) {
        list = inputs.filter((l) => l.indexOf(str) === 0 && l !== str);
        if (curr > list.length) {
            curr = list.length;
        }
    }
    const delta = backward ? -1 : 1;
    const length = list.length + 1; // +1 for empty input
    curr = (curr + length + delta) % length;
    return [curr < list.length ? list[curr] : str, curr];
}

function attachFaviconToImgSrc(tab, imgEl) {
    const browserName = getBrowserName();
    if (browserName === "Chrome") {
        imgEl.src = chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(tab.url)}`);
    } else if (browserName.startsWith("Safari")) {
        imgEl.src = new URL(tab.url).origin + "/favicon.ico";
    } else {
        imgEl.src = tab.favIconUrl;
    }
}

async function hashString(str, algorithm = 'SHA-256') {
    const encoder = new TextEncoder();
    const data = encoder.encode(str);
    const hashBuffer = await crypto.subtle.digest(algorithm, data);

    // Convert to hex string
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');

    return hashHex;
}




/***/ },

/***/ "./node_modules/dompurify/dist/purify.es.mjs"
/*!***************************************************!*\
  !*** ./node_modules/dompurify/dist/purify.es.mjs ***!
  \***************************************************/
(__unused_webpack___webpack_module__, __webpack_exports__, __webpack_require__) {

__webpack_require__.r(__webpack_exports__);
/* harmony export */ __webpack_require__.d(__webpack_exports__, {
/* harmony export */   "default": () => (/* binding */ purify_default)
/* harmony export */ });
/*! @license DOMPurify 3.5.2 | (c) Cure53 and other contributors | Released under the Apache license 2.0 and Mozilla Public License 2.0 | github.com/cure53/DOMPurify/blob/3.5.2/LICENSE */
function _OverloadYield(e, d) {
	this.v = e, this.k = d;
}
function _arrayLikeToArray(r, a) {
	(null == a || a > r.length) && (a = r.length);
	for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e];
	return n;
}
function _iterableToArrayLimit(r, l) {
	var t = null == r ? null : "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"];
	if (Array.isArray(r) && (null == t || t === ("undefined" != typeof Symbol && [][Symbol.iterator]) || t === []["@@iterator"])) return r;
	if (null != t) {
		var e, n, i, a, o = [], u = !0, f = !1;
		try {
			if (i = (t = t.call(r)).next, 0 === l) {
				if (Object(t) !== t) return;
				u = !1;
			} else for (; !(u = (e = i.call(t)).done) && (o.push(e.value), o.length !== l); u = !0);
		} catch (r) {
			f = !0, n = r;
		} finally {
			try {
				if (!u && null != (a = t.return) && (a = a.call(t), Object(a) !== a)) return;
			} finally {
				if (f) throw n;
			}
		}
		return o;
	}
}
function _nonIterableRest() {
	throw new TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
}
/*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */
function _slicedToArray(r, e) {
	return _iterableToArrayLimit(r, e) || _unsupportedIterableToArray(r, e) || _nonIterableRest();
}
function _unsupportedIterableToArray(r, a) {
	if (r) {
		if ("string" == typeof r) return _arrayLikeToArray(r, a);
		var t = {}.toString.call(r).slice(8, -1);
		return "Object" === t && r.constructor && (t = r.constructor.name), "Map" === t || "Set" === t ? Array.from(r) : "Arguments" === t || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(t) ? _arrayLikeToArray(r, a) : void 0;
	}
}
function AsyncGenerator(e) {
	var t, n;
	function resume(t, n) {
		try {
			var r = e[t](n), o = r.value, u = o instanceof _OverloadYield;
			Promise.resolve(u ? o.v : o).then(function(n) {
				if (u) {
					var i = "return" === t && o.k ? t : "next";
					if (!o.k || n.done) return resume(i, n);
					n = e[i](n).value;
				}
				settle(!!r.done, n);
			}, function(e) {
				resume("throw", e);
			});
		} catch (e) {
			settle(2, e);
		}
	}
	function settle(e, r) {
		2 === e ? t.reject(r) : t.resolve({
			value: r,
			done: e
		}), (t = t.next) ? resume(t.key, t.arg) : n = null;
	}
	this._invoke = function(e, r) {
		return new Promise(function(o, u) {
			var i = {
				key: e,
				arg: r,
				resolve: o,
				reject: u,
				next: null
			};
			n ? n = n.next = i : (t = n = i, resume(e, r));
		});
	}, "function" != typeof e.return && (this.return = void 0);
}
AsyncGenerator.prototype["function" == typeof Symbol && Symbol.asyncIterator || "@@asyncIterator"] = function() {
	return this;
}, AsyncGenerator.prototype.next = function(e) {
	return this._invoke("next", e);
}, AsyncGenerator.prototype.throw = function(e) {
	return this._invoke("throw", e);
}, AsyncGenerator.prototype.return = function(e) {
	return this._invoke("return", e);
};
const entries = Object.entries;
const objectKeys = Object.keys;
const setPrototypeOf = Object.setPrototypeOf;
const getPrototypeOf = Object.getPrototypeOf;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const freeze = Object.freeze;
const seal = Object.seal;
const create = Object.create;
const apply = Reflect.apply;
const construct = Reflect.construct;
const NODE_TYPE = {
	element: 1,
	text: 3,
	processingInstruction: 7,
	comment: 8,
	document: 9,
	documentFragment: 11
};
const arrayForEach = unapply(Array.prototype.forEach);
const arrayLastIndexOf = unapply(Array.prototype.lastIndexOf);
const arrayPop = unapply(Array.prototype.pop);
const arrayPush = unapply(Array.prototype.push);
const arraySlice = unapply(Array.prototype.slice);
const arraySplice = unapply(Array.prototype.splice);
const arrayIsArray = Array.isArray;
const setCreate = unconstruct(Set);
const setAdd = unapply(Set.prototype.add);
const setHas = unapply(Set.prototype.has);
const setDelete = unapply(Set.prototype.delete);
const mapCreate = unconstruct(Map);
const mapGet = unapply(Map.prototype.get);
const mapSet = unapply(Map.prototype.set);
const stringToLowerCase = unapply(String.prototype.toLowerCase);
const stringToString = unapply(String.prototype.toString);
const stringMatch = unapply(String.prototype.match);
const stringReplace = unapply(String.prototype.replace);
const stringIndexOf = unapply(String.prototype.indexOf);
const stringTrim = unapply(String.prototype.trim);
const numberToString = unapply(Number.prototype.toString);
const booleanToString = unapply(Boolean.prototype.toString);
const bigintToString = typeof BigInt === "undefined" ? null : unapply(BigInt.prototype.toString);
const symbolToString = typeof Symbol === "undefined" ? null : unapply(Symbol.prototype.toString);
const objectHasOwnProperty = unapply(Object.prototype.hasOwnProperty);
const objectToString = unapply(Object.prototype.toString);
const regExpTestRaw = RegExp.prototype.test;
const regExpTest = function regExpTest(regExp, value) {
	if (regExp instanceof RegExp) regExp.lastIndex = 0;
	return apply(regExpTestRaw, regExp, [value]);
};
const typeErrorCreate = unconstruct(TypeError);
/**
* Creates a new function that calls the given function with a specified thisArg and arguments.
*
* @param func - The function to be wrapped and called.
* @returns A new function that calls the given function with a specified thisArg and arguments.
*/
function unapply(func) {
	return function(thisArg) {
		for (var _len = arguments.length, args = new Array(_len > 1 ? _len - 1 : 0), _key = 1; _key < _len; _key++) args[_key - 1] = arguments[_key];
		return apply(func, thisArg, args);
	};
}
/**
* Creates a new function that constructs an instance of the given constructor function with the provided arguments.
*
* @param func - The constructor function to be wrapped and called.
* @returns A new function that constructs an instance of the given constructor function with the provided arguments.
*/
function unconstruct(Func) {
	return function() {
		for (var _len2 = arguments.length, args = new Array(_len2), _key2 = 0; _key2 < _len2; _key2++) args[_key2] = arguments[_key2];
		return construct(Func, args);
	};
}
/**
* Add properties to a lookup table
*
* @param set - The set to which elements will be added.
* @param array - The array containing elements to be added to the set.
* @param transformCaseFunc - An optional function to transform the case of each element before adding to the set.
* @returns The modified set with added elements.
*/
function addToSet(set, array) {
	let transformCaseFunc = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : stringToLowerCase;
	setPrototypeOf(set, null);
	if (!arrayIsArray(array)) return set;
	let l = array.length;
	while (l--) {
		const element = array[l];
		set[typeof element === "string" ? transformCaseFunc(element) : element] = true;
	}
	return set;
}
/**
* Copy an array to harden against CSPP: holes are filled with null, so a
* polluted Array.prototype index cannot show through. The caller's array is
* left untouched.
*
* @param array - The array to be copied.
* @returns The cleaned copy of the array
*/
function cleanArray(array) {
	const copy = [];
	for (let index = 0; index < array.length; index++) copy[index] = objectHasOwnProperty(array, index) ? array[index] : null;
	return copy;
}
/**
* Shallow clone an object
*
* @param object - The object to be cloned.
* @returns A new object that copies the original.
*/
function clone(object) {
	const newObject = create(null);
	for (const _ref of entries(object)) {
		var _ref2 = _slicedToArray(_ref, 2);
		const property = _ref2[0];
		const value = _ref2[1];
		if (arrayIsArray(value)) newObject[property] = cleanArray(value);
		else if (value && typeof value === "object" && value.constructor === Object) newObject[property] = clone(value);
		else newObject[property] = value;
	}
	return newObject;
}
/**
* Copy a flat lookup table
*
* @param set - The set to copy.
* @returns A new prototype-free set with the same entries.
*/
function cloneSet(set) {
	const newSet = create(null);
	const keys = objectKeys(set);
	let l = keys.length;
	while (l--) newSet[keys[l]] = set[keys[l]];
	return newSet;
}
/**
* Convert non-node values into strings without depending on direct property access.
*
* @param value - The value to stringify.
* @returns A string representation of the provided value.
*/
function stringifyValue(value) {
	switch (typeof value) {
		case "string": return value;
		case "number": return numberToString(value);
		case "boolean": return booleanToString(value);
		case "bigint": return bigintToString ? bigintToString(value) : "0";
		case "symbol": return symbolToString ? symbolToString(value) : "Symbol()";
		case "undefined": return objectToString(value);
		case "function":
		case "object": {
			if (value === null) return objectToString(value);
			const valueAsRecord = value;
			const valueToString = lookupGetter(valueAsRecord, "toString");
			if (typeof valueToString === "function") {
				const stringified = valueToString(valueAsRecord);
				return typeof stringified === "string" ? stringified : objectToString(stringified);
			}
			return objectToString(value);
		}
		default: return objectToString(value);
	}
}
/**
* This method automatically checks if the prop is function or getter and behaves accordingly.
*
* @param object - The object to look up the getter function in its prototype chain.
* @param prop - The property name for which to find the getter function.
* @returns The getter function found in the prototype chain or a fallback function.
*/
function lookupGetter(object, prop) {
	while (object !== null) {
		const desc = getOwnPropertyDescriptor(object, prop);
		if (desc) {
			if (desc.get) return unapply(desc.get);
			if (typeof desc.value === "function") return unapply(desc.value);
		}
		object = getPrototypeOf(object);
	}
	function fallbackValue() {
		return null;
	}
	return fallbackValue;
}
/**
* Like lookupGetter, but for accessor properties only, and returns null
* instead of a null-returning fallback when no getter exists on the chain.
* Lets a caller fall back to a direct property read in environments that
* lack the getter, where a fallback returning null would be indistinguishable
* from a legitimate null value (e.g. namespaceURI of a no-namespace element).
*
* @param object - The object (usually a prototype) to start the lookup at.
* @param prop - The accessor property name.
* @returns The unapplied getter, or null if none was found.
*/
function lookupAccessor(object, prop) {
	while (object !== null) {
		const desc = getOwnPropertyDescriptor(object, prop);
		if (desc) return desc.get ? unapply(desc.get) : null;
		object = getPrototypeOf(object);
	}
	return null;
}
function isRegex(value) {
	if (!value) return false;
	try {
		regExpTest(value, "");
		return true;
	} catch (_unused) {
		return false;
	}
}
const html$1 = freeze([
	"a",
	"abbr",
	"acronym",
	"address",
	"area",
	"article",
	"aside",
	"audio",
	"b",
	"bdi",
	"bdo",
	"big",
	"blink",
	"blockquote",
	"body",
	"br",
	"button",
	"canvas",
	"caption",
	"center",
	"cite",
	"code",
	"col",
	"colgroup",
	"content",
	"data",
	"datalist",
	"dd",
	"decorator",
	"del",
	"details",
	"dfn",
	"dialog",
	"dir",
	"div",
	"dl",
	"dt",
	"element",
	"em",
	"fieldset",
	"figcaption",
	"figure",
	"font",
	"footer",
	"form",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"head",
	"header",
	"hgroup",
	"hr",
	"html",
	"i",
	"img",
	"input",
	"ins",
	"kbd",
	"label",
	"legend",
	"li",
	"main",
	"map",
	"mark",
	"marquee",
	"menu",
	"menuitem",
	"meter",
	"nav",
	"nobr",
	"ol",
	"optgroup",
	"option",
	"output",
	"p",
	"picture",
	"pre",
	"progress",
	"q",
	"rp",
	"rt",
	"ruby",
	"s",
	"samp",
	"search",
	"section",
	"select",
	"shadow",
	"slot",
	"small",
	"source",
	"spacer",
	"span",
	"strike",
	"strong",
	"style",
	"sub",
	"summary",
	"sup",
	"table",
	"tbody",
	"td",
	"template",
	"textarea",
	"tfoot",
	"th",
	"thead",
	"time",
	"tr",
	"track",
	"tt",
	"u",
	"ul",
	"var",
	"video",
	"wbr"
]);
const svg$1 = freeze([
	"svg",
	"a",
	"altglyph",
	"altglyphdef",
	"altglyphitem",
	"animatecolor",
	"animatemotion",
	"animatetransform",
	"circle",
	"clippath",
	"defs",
	"desc",
	"ellipse",
	"filter",
	"font",
	"g",
	"glyph",
	"glyphref",
	"hkern",
	"image",
	"line",
	"lineargradient",
	"marker",
	"mask",
	"metadata",
	"mpath",
	"path",
	"pattern",
	"polygon",
	"polyline",
	"radialgradient",
	"rect",
	"stop",
	"style",
	"switch",
	"symbol",
	"text",
	"textpath",
	"title",
	"tref",
	"tspan",
	"view",
	"vkern"
]);
const svgFilters = freeze([
	"feBlend",
	"feColorMatrix",
	"feComponentTransfer",
	"feComposite",
	"feConvolveMatrix",
	"feDiffuseLighting",
	"feDisplacementMap",
	"feDistantLight",
	"feDropShadow",
	"feFlood",
	"feFuncA",
	"feFuncB",
	"feFuncG",
	"feFuncR",
	"feGaussianBlur",
	"feImage",
	"feMerge",
	"feMergeNode",
	"feMorphology",
	"feOffset",
	"fePointLight",
	"feSpecularLighting",
	"feSpotLight",
	"feTile",
	"feTurbulence"
]);
const svgDisallowed = freeze([
	"animate",
	"color-profile",
	"cursor",
	"discard",
	"font-face",
	"font-face-format",
	"font-face-name",
	"font-face-src",
	"font-face-uri",
	"foreignobject",
	"hatch",
	"hatchpath",
	"mesh",
	"meshgradient",
	"meshpatch",
	"meshrow",
	"missing-glyph",
	"script",
	"set",
	"solidcolor",
	"unknown",
	"use"
]);
const mathMl$1 = freeze([
	"math",
	"menclose",
	"merror",
	"mfenced",
	"mfrac",
	"mglyph",
	"mi",
	"mlabeledtr",
	"mmultiscripts",
	"mn",
	"mo",
	"mover",
	"mpadded",
	"mphantom",
	"mroot",
	"mrow",
	"ms",
	"mspace",
	"msqrt",
	"mstyle",
	"msub",
	"msup",
	"msubsup",
	"mtable",
	"mtd",
	"mtext",
	"mtr",
	"munder",
	"munderover",
	"mprescripts"
]);
const mathMlDisallowed = freeze([
	"maction",
	"maligngroup",
	"malignmark",
	"mlongdiv",
	"mscarries",
	"mscarry",
	"msgroup",
	"mstack",
	"msline",
	"msrow",
	"semantics",
	"annotation",
	"annotation-xml",
	"none"
]);
const text = freeze(["#text"]);
const html = freeze([
	"accept",
	"action",
	"align",
	"alt",
	"autocapitalize",
	"autocomplete",
	"autopictureinpicture",
	"autoplay",
	"background",
	"bgcolor",
	"border",
	"capture",
	"cellpadding",
	"cellspacing",
	"checked",
	"cite",
	"class",
	"clear",
	"color",
	"cols",
	"colspan",
	"command",
	"commandfor",
	"controls",
	"controlslist",
	"coords",
	"crossorigin",
	"datetime",
	"decoding",
	"default",
	"dir",
	"disabled",
	"disablepictureinpicture",
	"disableremoteplayback",
	"download",
	"draggable",
	"enctype",
	"enterkeyhint",
	"exportparts",
	"face",
	"for",
	"headers",
	"height",
	"hidden",
	"high",
	"href",
	"hreflang",
	"id",
	"inert",
	"inputmode",
	"integrity",
	"ismap",
	"kind",
	"label",
	"lang",
	"list",
	"loading",
	"loop",
	"low",
	"max",
	"maxlength",
	"media",
	"method",
	"min",
	"minlength",
	"multiple",
	"muted",
	"name",
	"nonce",
	"noshade",
	"novalidate",
	"nowrap",
	"open",
	"optimum",
	"part",
	"pattern",
	"placeholder",
	"playsinline",
	"popover",
	"popovertarget",
	"popovertargetaction",
	"poster",
	"preload",
	"pubdate",
	"radiogroup",
	"readonly",
	"rel",
	"required",
	"rev",
	"reversed",
	"role",
	"rows",
	"rowspan",
	"spellcheck",
	"scope",
	"selected",
	"shape",
	"size",
	"sizes",
	"slot",
	"span",
	"srclang",
	"start",
	"src",
	"srcset",
	"step",
	"style",
	"summary",
	"tabindex",
	"title",
	"translate",
	"type",
	"usemap",
	"valign",
	"value",
	"width",
	"wrap",
	"xmlns"
]);
const svg = freeze([
	"accent-height",
	"accumulate",
	"additive",
	"alignment-baseline",
	"amplitude",
	"ascent",
	"attributename",
	"attributetype",
	"azimuth",
	"basefrequency",
	"baseline-shift",
	"begin",
	"bias",
	"by",
	"class",
	"clip",
	"clippathunits",
	"clip-path",
	"clip-rule",
	"color",
	"color-interpolation",
	"color-interpolation-filters",
	"color-profile",
	"color-rendering",
	"cx",
	"cy",
	"d",
	"dx",
	"dy",
	"diffuseconstant",
	"direction",
	"display",
	"divisor",
	"dominant-baseline",
	"dur",
	"edgemode",
	"elevation",
	"end",
	"exponent",
	"fill",
	"fill-opacity",
	"fill-rule",
	"filter",
	"filterunits",
	"flood-color",
	"flood-opacity",
	"font-family",
	"font-size",
	"font-size-adjust",
	"font-stretch",
	"font-style",
	"font-variant",
	"font-weight",
	"fx",
	"fy",
	"g1",
	"g2",
	"glyph-name",
	"glyphref",
	"gradientunits",
	"gradienttransform",
	"height",
	"href",
	"id",
	"image-rendering",
	"in",
	"in2",
	"intercept",
	"k",
	"k1",
	"k2",
	"k3",
	"k4",
	"kerning",
	"keypoints",
	"keysplines",
	"keytimes",
	"lang",
	"lengthadjust",
	"letter-spacing",
	"kernelmatrix",
	"kernelunitlength",
	"lighting-color",
	"local",
	"marker-end",
	"marker-mid",
	"marker-start",
	"markerheight",
	"markerunits",
	"markerwidth",
	"maskcontentunits",
	"maskunits",
	"max",
	"mask",
	"mask-type",
	"media",
	"method",
	"mode",
	"min",
	"name",
	"numoctaves",
	"offset",
	"operator",
	"opacity",
	"order",
	"orient",
	"orientation",
	"origin",
	"overflow",
	"paint-order",
	"path",
	"pathlength",
	"patterncontentunits",
	"patterntransform",
	"patternunits",
	"pointer-events",
	"points",
	"preservealpha",
	"preserveaspectratio",
	"primitiveunits",
	"r",
	"rx",
	"ry",
	"radius",
	"refx",
	"refy",
	"repeatcount",
	"repeatdur",
	"restart",
	"result",
	"rotate",
	"scale",
	"seed",
	"shape-rendering",
	"slope",
	"specularconstant",
	"specularexponent",
	"spreadmethod",
	"startoffset",
	"stddeviation",
	"stitchtiles",
	"stop-color",
	"stop-opacity",
	"stroke-dasharray",
	"stroke-dashoffset",
	"stroke-linecap",
	"stroke-linejoin",
	"stroke-miterlimit",
	"stroke-opacity",
	"stroke",
	"stroke-width",
	"style",
	"surfacescale",
	"systemlanguage",
	"tabindex",
	"tablevalues",
	"targetx",
	"targety",
	"transform",
	"transform-origin",
	"text-anchor",
	"text-decoration",
	"text-orientation",
	"text-rendering",
	"textlength",
	"type",
	"u1",
	"u2",
	"unicode",
	"values",
	"vector-effect",
	"viewbox",
	"visibility",
	"version",
	"vert-adv-y",
	"vert-origin-x",
	"vert-origin-y",
	"width",
	"word-spacing",
	"wrap",
	"writing-mode",
	"xchannelselector",
	"ychannelselector",
	"x",
	"x1",
	"x2",
	"xmlns",
	"y",
	"y1",
	"y2",
	"z",
	"zoomandpan"
]);
const mathMl = freeze([
	"accent",
	"accentunder",
	"align",
	"bevelled",
	"close",
	"columnalign",
	"columnlines",
	"columnspacing",
	"columnspan",
	"denomalign",
	"depth",
	"dir",
	"display",
	"displaystyle",
	"encoding",
	"fence",
	"frame",
	"height",
	"href",
	"id",
	"largeop",
	"length",
	"linethickness",
	"lquote",
	"lspace",
	"mathbackground",
	"mathcolor",
	"mathsize",
	"mathvariant",
	"maxsize",
	"minsize",
	"movablelimits",
	"notation",
	"numalign",
	"open",
	"rowalign",
	"rowlines",
	"rowspacing",
	"rowspan",
	"rspace",
	"rquote",
	"scriptlevel",
	"scriptminsize",
	"scriptsizemultiplier",
	"selection",
	"separator",
	"separators",
	"stretchy",
	"subscriptshift",
	"supscriptshift",
	"symmetric",
	"voffset",
	"width",
	"xmlns"
]);
const xml = freeze([
	"xlink:href",
	"xml:id",
	"xlink:title",
	"xml:space",
	"xmlns:xlink"
]);
const MUSTACHE_EXPR = seal(/{{[\w\W]*|^[\w\W]*}}/g);
const ERB_EXPR = seal(/<%[\w\W]*|^[\w\W]*%>/g);
const TMPLIT_EXPR = seal(/\${[\w\W]*/g);
const TMPL_MARKER = seal(/{{|}}|\${|<%|%>/);
const TMPL_MARKER_TRAILING = seal(/[{}%$<]+$/g);
const NON_WHITESPACE = seal(/[^\t\n\f\r ]/);
const NUL = seal(/\u0000/g);
const DATA_ATTR = seal(/^data-[\-\w.\u00B7-\uFFFF]+$/);
const ARIA_ATTR = seal(/^aria-[\-\w]+$/);
const IS_ALLOWED_URI = seal(/^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i);
const IS_SCRIPT_OR_DATA = seal(/^(?:\w+script|data):/i);
const ATTR_WHITESPACE = seal(/[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g);
const DOCTYPE_NAME = seal(/^html$/i);
const CUSTOM_ELEMENT = seal(/^[a-z][.\w]*(-[.\w]+)+$/i);
const ELEMENT_MARKUP_PROBE = seal(/<[/\w!]/g);
const COMMENT_MARKUP_PROBE = seal(/<[/\w]/g);
const COMMENT_UNSAFE = seal(/<[/\w]|^-?>|--!?>|<!-$/g);
const FALLBACK_TAG_CLOSE = seal(/<\/no(script|embed|frames)/i);
const SELF_CLOSING_TAG = seal(/\/>/i);
const ATTR_VALUE_BREAKOUT = seal(/((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i);
const LEADING_WHITESPACE = seal(/^[\r\n\t ]+/);
/**
* What the in-place machinery needs from the DOMPurify instance it serves.
* The DOM accessors are the instance's cached, clobber-safe ones. The
* functions below them read state that changes with every sanitize() call,
* or reach back into the walk.
*/
/**
* Everything IN_PLACE needs beyond the normal walk: the caller's tree is
* live, so nodes that leave it have to be disarmed, nodes the walk missed
* have to be caught up on, and a tree that cannot be returned has to be
* emptied.
*
* @param env the owning instance's accessors and callbacks
* @returns the in-place helpers
*/
function createInPlaceSanitizer(env) {
	const getAttributes = env.getAttributes, getChildNodes = env.getChildNodes, getParentNode = env.getParentNode, getShadowRoot = env.getShadowRoot, removeChild = env.removeChild, MutationObserver = env.MutationObserver, readNodeType = env.readNodeType, readNodeName = env.readNodeName, isDocumentFragment = env.isDocumentFragment, stripAttributeNode = env.stripAttributeNode, isPatchLinkageAttribute = env.isPatchLinkageAttribute, transformCase = env.transformCase, isAllowedAttribute = env.isAllowedAttribute, isSafeForXml = env.isSafeForXml, getRemoved = env.getRemoved, createNodeIterator = env.createNodeIterator, sanitizeNode = env.sanitizeNode, runShadowNodeHooks = env.runShadowNodeHooks;
	let visitedNodes = null;
	let returnCounts = null;
	const saveTracking = function saveTracking() {
		return {
			visitedNodes,
			returnCounts
		};
	};
	const startTracking = function startTracking() {
		visitedNodes = setCreate();
		returnCounts = mapCreate();
	};
	const restoreTracking = function restoreTracking(saved) {
		visitedNodes = saved.visitedNodes;
		returnCounts = saved.returnCounts;
	};
	/**
	* Iterative depth-first walk, so deep trees cannot overflow the call stack,
	* reading through the cached getters, so clobbering cannot hide children.
	* When `visit` returns false, the node's children are skipped. With
	* `intoShadow`, open shadow roots are walked after their host's children.
	*
	* @param root where to start
	* @param visit called for every node
	* @param intoShadow whether to enter open shadow roots
	*/
	const walkTree = function walkTree(root, visit) {
		let intoShadow = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : false;
		const stack = [root];
		while (stack.length > 0) {
			const node = stack.pop();
			if (visit(node) === false) continue;
			if (intoShadow && readNodeType(node) === NODE_TYPE.element) {
				const shadowRoot = getShadowRoot(node);
				if (isDocumentFragment(shadowRoot)) stack.push(shadowRoot);
			}
			const childNodes = getChildNodes(node);
			if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push(childNodes[i]);
		}
	};
	/**
	* Removes an element's attributes without book-keeping. Used to neutralize
	* nodes discarded from an in-place tree.
	*
	* @param element the element to strip
	* @param keepAllowed whether attributes on the allowlist stay
	*/
	const stripAttributes = function stripAttributes(element, keepAllowed) {
		const attributes = getAttributes(element);
		if (!attributes) return;
		for (let i = attributes.length - 1; i >= 0; --i) {
			const attribute = attributes[i];
			const name = attribute && attribute.name;
			if (typeof name === "string" && !(keepAllowed && isAllowedAttribute(name))) stripAttributeNode(element, attribute, name);
		}
	};
	/**
	* Strips disallowed attributes from every element of a discarded subtree,
	* so a handler that is already queued (a loading image) cannot fire.
	*
	* @param root the root of a removed subtree
	*/
	const neutralizeSubtree = function neutralizeSubtree(root) {
		walkTree(root, (node) => {
			if (readNodeType(node) === NODE_TYPE.element) stripAttributes(node, true);
		});
	};
	/**
	* Fail-closed teardown of an in-place root: strip every disallowed attribute
	* in the subtree first, so nothing armed is left behind, then remove all
	* children and the root's own attributes.
	*
	* @param root the in-place root to empty
	*/
	const neutralizeRoot = function neutralizeRoot(root) {
		neutralizeSubtree(root);
		const childNodes = getChildNodes(root);
		if (childNodes) arrayForEach(arraySlice(childNodes), (child) => {
			try {
				removeChild(root, child);
			} catch (_) {}
		});
		if (readNodeType(root) === NODE_TYPE.element) stripAttributes(root, false);
	};
	/**
	* All nodes under `root`, root first, including open shadow roots. Template
	* content is not entered, it is inert.
	*
	* @param root the in-place root
	* @return the nodes
	*/
	const collectLiveNodes = function collectLiveNodes(root) {
		const nodes = [];
		walkTree(root, (node) => {
			nodes.push(node);
		}, true);
		return nodes;
	};
	/**
	* Watches every <selectedcontent> under the in-place root. The engine
	* re-mirrors the selected <option> into it whenever the walk changes the
	* selection, and drops the previous copy armed and otherwise out of reach.
	*
	* @param before the root's nodes, collected before the walk
	* @return the observer, or null if there is nothing to watch
	*/
	const observeMirrorTargets = function observeMirrorTargets(before) {
		let observer = null;
		if (!MutationObserver) return observer;
		arrayForEach(before, (node) => {
			if (readNodeType(node) === NODE_TYPE.element && transformCase(readNodeName(node)) === "selectedcontent") {
				observer = observer || new MutationObserver(() => void 0);
				observer.observe(node, { childList: true });
			}
		});
		return observer;
	};
	/**
	* Neutralizes every mirror copy that entered or left a watched
	* <selectedcontent>, wherever it is now.
	*
	* @param observer the observer from observeMirrorTargets
	*/
	const neutralizeMirrorCopies = function neutralizeMirrorCopies(observer) {
		arrayForEach(observer.takeRecords(), (record) => {
			arrayForEach(record.addedNodes, neutralizeSubtree);
			arrayForEach(record.removedNodes, neutralizeSubtree);
		});
		observer.disconnect();
	};
	/**
	* Strips disallowed attributes from every element that was under the
	* in-place root when the call started and no longer is, whatever removed
	* or moved it.
	*
	* @param root the in-place root
	* @param before the root's nodes, collected before the walk
	*/
	const neutralizeEscapedElements = function neutralizeEscapedElements(root, before) {
		const reachable = setCreate();
		arrayForEach(collectLiveNodes(root), (node) => {
			if (readNodeType(node) === NODE_TYPE.element) setAdd(reachable, node);
		});
		arrayForEach(before, (node) => {
			if (readNodeType(node) === NODE_TYPE.element && !setHas(reachable, node)) stripAttributes(node, true);
		});
	};
	/**
	* Neutralizes everything that left the in-place tree during the call: what
	* DOMPurify removed, and what hooks or custom elements removed or moved out.
	*
	* @param root the in-place root
	* @param before the root's nodes, collected before the walk
	* @return true if the root itself was removed
	*/
	const neutralizeDiscarded = function neutralizeDiscarded(root, before) {
		let rootRemoved = false;
		arrayForEach(getRemoved(), (entry) => {
			if (entry.element) {
				rootRemoved = rootRemoved || entry.element === root;
				neutralizeSubtree(entry.element);
			}
		});
		neutralizeEscapedElements(root, before);
		return rootRemoved;
	};
	/**
	* Fail-closed teardown of an in-place tree that cannot be returned: empties
	* the root and neutralizes everything that was under it, open shadow roots
	* included.
	*
	* @param root the in-place root
	* @param before the root's nodes, collected before the walk
	*/
	const failClosed = function failClosed(root, before) {
		neutralizeRoot(root);
		neutralizeDiscarded(root, before);
	};
	const MAX_UNVISITED_ROUNDS = 8;
	const TREE_KEPT_CHANGING = "the tree kept changing during in-place sanitization; refusing to return it";
	/**
	* Records that _sanitizeElements processed `node`. No-op outside IN_PLACE.
	* Fails closed when a node that left the tree comes back too often.
	*
	* @param node the node being processed
	*/
	const markVisited = function markVisited(node) {
		if (!visitedNodes) return;
		setAdd(visitedNodes, node);
		const returns = mapGet(returnCounts, node);
		if (returns === void 0) return;
		if (returns >= MAX_UNVISITED_ROUNDS) throw typeErrorCreate(TREE_KEPT_CHANGING);
		mapSet(returnCounts, node, returns + 1);
	};
	/**
	* Forgets that `node` was processed: it was removed or detached. If a hook
	* or custom element puts it back, sanitizeUnvisitedNodes handles it again.
	*
	* @param node the node that left the tree
	*/
	const unmarkVisited = function unmarkVisited(node) {
		if (!visitedNodes) return;
		setDelete(visitedNodes, node);
		if (mapGet(returnCounts, node) === void 0) mapSet(returnCounts, node, 0);
	};
	/**
	* One sanitizeUnvisitedNodes pass over the root or an open shadow root.
	*
	* @param container the root or an open shadow root
	* @param inShadow whether container is a shadow root
	* @param root the in-place root
	* @param original the root's nodes collected before the walk, as a set
	*/
	const sanitizeUnvisitedIn = function sanitizeUnvisitedIn(container, inShadow, root, original) {
		const iterator = createNodeIterator(container);
		let node;
		while (node = iterator.nextNode()) {
			if (!setHas(original, node) || setHas(visitedNodes, node)) continue;
			if (inShadow) runShadowNodeHooks(node);
			sanitizeNode(node, root);
		}
	};
	return {
		saveTracking,
		startTracking,
		restoreTracking,
		markVisited,
		unmarkVisited,
		neutralizeSubtree,
		neutralizePatchLinkage: function neutralizePatchLinkage(root) {
			if (!isSafeForXml()) return;
			walkTree(root, (node) => {
				const nodeType = readNodeType(node);
				if (nodeType === NODE_TYPE.processingInstruction || nodeType === NODE_TYPE.comment && regExpTest(COMMENT_MARKUP_PROBE, node.data)) {
					const parentNode = node === root ? null : getParentNode(node);
					if (parentNode) {
						arrayPush(getRemoved(), { element: node });
						removeChild(parentNode, node);
					}
					return false;
				}
				if (nodeType === NODE_TYPE.element) {
					const element = node;
					const lcTag = transformCase(readNodeName(node));
					try {
						if (element.hasAttribute && element.hasAttribute("patchsrc")) element.removeAttribute("patchsrc");
						if (element.hasAttribute && element.hasAttribute("for") && isPatchLinkageAttribute("for", lcTag)) element.removeAttribute("for");
					} catch (_) {}
				}
				return true;
			});
		},
		collectLiveNodes,
		observeMirrorTargets,
		neutralizeMirrorCopies,
		sanitizeUnvisitedNodes: function sanitizeUnvisitedNodes(root, before) {
			const visited = visitedNodes;
			let original = null;
			const getOriginal = () => {
				if (!original) {
					original = setCreate();
					arrayForEach(before, (beforeNode) => {
						setAdd(original, beforeNode);
					});
				}
				return original;
			};
			for (let round = 0;; round++) {
				const live = collectLiveNodes(root);
				const containers = [root];
				let pending = false;
				arrayForEach(live, (node) => {
					if (readNodeType(node) === NODE_TYPE.documentFragment) arrayPush(containers, node);
					else if (!pending && !setHas(visited, node)) pending = setHas(getOriginal(), node);
				});
				if (!pending) return;
				if (round >= MAX_UNVISITED_ROUNDS) throw typeErrorCreate(TREE_KEPT_CHANGING);
				arrayForEach(containers, (container, index) => {
					sanitizeUnvisitedIn(container, index > 0, root, getOriginal());
				});
			}
		},
		neutralizeDiscarded,
		failClosed
	};
}
const LITERAL_TEXT_ELEMENTS = freeze(addToSet({}, [
	"style",
	"script",
	"xmp",
	"iframe",
	"noembed",
	"noframes",
	"plaintext",
	"noscript"
]));
const ESCAPABLE_TEXT_ELEMENTS = freeze(addToSet({}, ["textarea", "title"]));
const VOID_ELEMENTS = freeze(addToSet({}, [
	"area",
	"base",
	"basefont",
	"bgsound",
	"br",
	"col",
	"embed",
	"frame",
	"hr",
	"img",
	"input",
	"keygen",
	"link",
	"meta",
	"param",
	"source",
	"track",
	"wbr"
]));
const getGlobal = function getGlobal() {
	return typeof window === "undefined" ? null : window;
};
/**
* Creates a no-op policy for internal use only.
* Don't export this function outside this module!
* @param trustedTypes The policy factory.
* @param purifyHostElement The Script element used to load DOMPurify (to determine policy name suffix).
* @return The policy created (or null, if Trusted Types
* are not supported or creating the policy failed).
*/
const _createTrustedTypesPolicy = function _createTrustedTypesPolicy(trustedTypes, purifyHostElement) {
	if (typeof trustedTypes !== "object" || typeof trustedTypes.createPolicy !== "function") return null;
	let suffix = null;
	const ATTR_NAME = "data-tt-policy-suffix";
	if (purifyHostElement && purifyHostElement.hasAttribute(ATTR_NAME)) suffix = purifyHostElement.getAttribute(ATTR_NAME);
	const policyName = "dompurify" + (suffix ? "#" + suffix : "");
	try {
		return trustedTypes.createPolicy(policyName, {
			createHTML(html) {
				return html;
			},
			createScriptURL(scriptUrl) {
				return scriptUrl;
			}
		});
	} catch (_) {
		console.warn("TrustedTypes policy " + policyName + " could not be created.");
		return null;
	}
};
const _createHooksMap = function _createHooksMap() {
	return {
		afterSanitizeAttributes: [],
		afterSanitizeElements: [],
		afterSanitizeShadowDOM: [],
		beforeSanitizeAttributes: [],
		beforeSanitizeElements: [],
		beforeSanitizeShadowDOM: [],
		uponSanitizeAttribute: [],
		uponSanitizeElement: [],
		uponSanitizeShadowNode: []
	};
};
/**
* Resolve a set-valued configuration option.
*
* @param cfg the cloned, prototype-free configuration object
* @param key the configuration property to read
* @param fallback the set to use when the option is absent or not an array
* @param options case transform, and an optional base set to extend a copy of
* @returns a fresh set built from cfg[key], or the fallback
*/
const _resolveSetOption = function _resolveSetOption(cfg, key, fallback, options) {
	return objectHasOwnProperty(cfg, key) && arrayIsArray(cfg[key]) ? addToSet(options.base ? cloneSet(options.base) : {}, cfg[key], options.transform) : fallback;
};
/**
* Resolve an object-valued configuration option.
*
* @param cfg the cloned, prototype-free configuration object
* @param key the configuration property to read
* @param fallback the read-only value to use when the option is absent
* @returns a prototype-free clone of cfg[key], or the fallback
*/
const _resolveObjectOption = function _resolveObjectOption(cfg, key, fallback) {
	const value = objectHasOwnProperty(cfg, key) ? cfg[key] : void 0;
	return value && typeof value === "object" ? clone(value) : fallback;
};
function createDOMPurify() {
	let window = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : getGlobal();
	const DOMPurify = (root) => createDOMPurify(root);
	DOMPurify.version = "3.5.2";
	DOMPurify.removed = [];
	if (!window || !window.document || window.document.nodeType !== NODE_TYPE.document || !window.Element) {
		DOMPurify.isSupported = false;
		return DOMPurify;
	}
	let document = window.document;
	const originalDocument = document;
	const HTMLTemplateElement = window.HTMLTemplateElement, Node = window.Node, Element = window.Element, NodeFilter = window.NodeFilter, DOMParser = window.DOMParser, MutationObserver = window.MutationObserver, trustedTypes = window.trustedTypes;
	const ElementPrototype = Element.prototype;
	const removeChild = lookupGetter(ElementPrototype, "removeChild");
	const removeAttributeNode = lookupGetter(ElementPrototype, "removeAttributeNode");
	const getNextSibling = lookupGetter(ElementPrototype, "nextSibling");
	const closest = lookupGetter(ElementPrototype, "closest");
	const getChildNodes = lookupGetter(ElementPrototype, "childNodes");
	const getParentNode = lookupGetter(ElementPrototype, "parentNode");
	const getShadowRoot = lookupGetter(ElementPrototype, "shadowRoot");
	const getAttributes = lookupGetter(ElementPrototype, "attributes");
	const getNodeType = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeType") : null;
	const getNodeName = Node && Node.prototype ? lookupGetter(Node.prototype, "nodeName") : null;
	const getOwnerDocument = Node && Node.prototype ? lookupGetter(Node.prototype, "ownerDocument") : null;
	const _readNodeType = function _readNodeType(node) {
		return getNodeType ? getNodeType(node) : node.nodeType;
	};
	const _readNodeName = function _readNodeName(node) {
		return getNodeName ? getNodeName(node) : node.nodeName;
	};
	const hostScript = originalDocument.currentScript;
	const currentScript = hostScript && getNodeName && stringToLowerCase(getNodeName(hostScript)) === "script" ? hostScript : null;
	const getNamespaceURI = lookupAccessor(ElementPrototype, "namespaceURI");
	const _readNamespaceURI = function _readNamespaceURI(element) {
		return getNamespaceURI ? getNamespaceURI(element) : element.namespaceURI;
	};
	const _readAttributes = function _readAttributes(node) {
		return _readNodeType(node) === NODE_TYPE.element ? getAttributes(node) : null;
	};
	if (typeof HTMLTemplateElement === "function") {
		const template = document.createElement("template");
		if (template.content && template.content.ownerDocument) document = template.content.ownerDocument;
	}
	let trustedTypesPolicy;
	let emptyHTML = "";
	let defaultTrustedTypesPolicy;
	let defaultTrustedTypesPolicyResolved = false;
	let IN_TRUSTED_TYPES_POLICY = 0;
	const _assertNotInTrustedTypesPolicy = function _assertNotInTrustedTypesPolicy() {
		if (IN_TRUSTED_TYPES_POLICY > 0) throw typeErrorCreate("A configured TRUSTED_TYPES_POLICY callback (createHTML or createScriptURL) must not call DOMPurify.sanitize, as that causes infinite recursion. Do not pass a policy whose callbacks wrap DOMPurify as TRUSTED_TYPES_POLICY; see the \"DOMPurify and Trusted Types\" section of the README.");
	};
	const _callTrustedTypesPolicy = function _callTrustedTypesPolicy(method, value) {
		_assertNotInTrustedTypesPolicy();
		IN_TRUSTED_TYPES_POLICY++;
		try {
			return trustedTypesPolicy[method](value);
		} finally {
			IN_TRUSTED_TYPES_POLICY--;
		}
	};
	const _createTrustedHTML = function _createTrustedHTML(html) {
		return _callTrustedTypesPolicy("createHTML", html);
	};
	const _createTrustedScriptURL = function _createTrustedScriptURL(scriptUrl) {
		return _callTrustedTypesPolicy("createScriptURL", scriptUrl);
	};
	const _signOutput = function _signOutput(html) {
		return trustedTypesPolicy && RETURN_TRUSTED_TYPE ? _createTrustedHTML(html) : html;
	};
	const _getDefaultTrustedTypesPolicy = function _getDefaultTrustedTypesPolicy() {
		if (!defaultTrustedTypesPolicyResolved) {
			defaultTrustedTypesPolicy = _createTrustedTypesPolicy(trustedTypes, currentScript);
			defaultTrustedTypesPolicyResolved = true;
		}
		return defaultTrustedTypesPolicy;
	};
	const _document = document, implementation = _document.implementation, createNodeIterator = _document.createNodeIterator, createDocumentFragment = _document.createDocumentFragment, getElementsByTagName = _document.getElementsByTagName;
	const importNode = originalDocument.importNode;
	let hooks = _createHooksMap();
	/**
	* Expose whether this browser supports running the full DOMPurify.
	*/
	DOMPurify.isSupported = Boolean(implementation) && typeof implementation.createDocument === "function";
	const MUSTACHE_EXPR$1 = MUSTACHE_EXPR, ERB_EXPR$1 = ERB_EXPR, TMPLIT_EXPR$1 = TMPLIT_EXPR, DATA_ATTR$1 = DATA_ATTR, ARIA_ATTR$1 = ARIA_ATTR, IS_SCRIPT_OR_DATA$1 = IS_SCRIPT_OR_DATA, ATTR_WHITESPACE$1 = ATTR_WHITESPACE, CUSTOM_ELEMENT$1 = CUSTOM_ELEMENT;
	let IS_ALLOWED_URI$1 = IS_ALLOWED_URI;
	/**
	* We consider the elements and attributes below to be safe. Ideally
	* don't add any new ones but feel free to remove unwanted ones.
	*/
	let ALLOWED_TAGS = null;
	const DEFAULT_ALLOWED_TAGS = addToSet({}, [
		...html$1,
		...svg$1,
		...svgFilters,
		...mathMl$1,
		...text
	]);
	let ALLOWED_ATTR = null;
	const DEFAULT_ALLOWED_ATTR = addToSet({}, [
		...html,
		...svg,
		...mathMl,
		...xml
	]);
	let CUSTOM_ELEMENT_HANDLING = null;
	let FORBID_TAGS = null;
	let FORBID_ATTR = null;
	let extraTagCheck = null;
	let extraAttrCheck = null;
	let ALLOW_ARIA_ATTR = true;
	let ALLOW_DATA_ATTR = true;
	let ALLOW_UNKNOWN_PROTOCOLS = false;
	let ALLOW_SELF_CLOSE_IN_ATTR = true;
	let SAFE_FOR_TEMPLATES = false;
	let SAFE_FOR_XML = true;
	let WHOLE_DOCUMENT = false;
	let SET_CONFIG = false;
	let SET_CONFIG_ALLOWED_TAGS = null;
	let SET_CONFIG_ALLOWED_ATTR = null;
	let FORCE_BODY = false;
	let RETURN_DOM = false;
	let RETURN_DOM_FRAGMENT = false;
	let RETURN_TRUSTED_TYPE = false;
	let SANITIZE_DOM = true;
	let SANITIZE_NAMED_PROPS = false;
	const SANITIZE_NAMED_PROPS_PREFIX = "user-content-";
	let KEEP_CONTENT = true;
	let IN_PLACE = false;
	let SANITIZED_SHADOW_ROOTS = null;
	let USE_PROFILES = false;
	let FORBID_CONTENTS = null;
	const DEFAULT_FORBID_CONTENTS = addToSet({}, [
		"annotation-xml",
		"audio",
		"colgroup",
		"desc",
		"foreignobject",
		"head",
		"iframe",
		"math",
		"mi",
		"mn",
		"mo",
		"ms",
		"mtext",
		"noembed",
		"noframes",
		"noscript",
		"plaintext",
		"script",
		"selectedcontent",
		"style",
		"svg",
		"template",
		"thead",
		"title",
		"video",
		"xmp"
	]);
	let DATA_URI_TAGS = null;
	const DEFAULT_DATA_URI_TAGS = addToSet({}, [
		"audio",
		"video",
		"img",
		"source",
		"image",
		"track"
	]);
	let URI_SAFE_ATTRIBUTES = null;
	const DEFAULT_URI_SAFE_ATTRIBUTES = addToSet({}, [
		"alt",
		"class",
		"for",
		"id",
		"label",
		"name",
		"pattern",
		"placeholder",
		"role",
		"summary",
		"title",
		"value",
		"style",
		"xmlns"
	]);
	const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
	const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
	const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
	let NAMESPACE = HTML_NAMESPACE;
	let ALLOWED_NAMESPACES = null;
	const DEFAULT_ALLOWED_NAMESPACES = addToSet({}, [
		MATHML_NAMESPACE,
		SVG_NAMESPACE,
		HTML_NAMESPACE
	], stringToString);
	const DEFAULT_MATHML_TEXT_INTEGRATION_POINTS = freeze(addToSet({}, [
		"mi",
		"mo",
		"mn",
		"ms",
		"mtext"
	]));
	let MATHML_TEXT_INTEGRATION_POINTS = null;
	const DEFAULT_HTML_INTEGRATION_POINTS = freeze(addToSet({}, ["annotation-xml"]));
	let HTML_INTEGRATION_POINTS = null;
	const DEFAULT_CUSTOM_ELEMENT_HANDLING = freeze(create(null));
	const COMMON_SVG_AND_HTML_ELEMENTS = addToSet({}, [
		"title",
		"style",
		"font",
		"a",
		"script"
	]);
	let PARSER_MEDIA_TYPE = null;
	const SUPPORTED_PARSER_MEDIA_TYPES = ["application/xhtml+xml", "text/html"];
	const DEFAULT_PARSER_MEDIA_TYPE = "text/html";
	let transformCaseFunc = null;
	let CONFIG = null;
	let ACTIVE_CONFIG = null;
	const formElement = document.createElement("form");
	const isRegexOrFunction = function isRegexOrFunction(testValue) {
		return testValue instanceof RegExp || testValue instanceof Function;
	};
	/**
	* _parseConfig
	*
	* @param cfg optional config literal
	*/
	const _parseConfig = function _parseConfig() {
		let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
		if (!cfg || typeof cfg !== "object") cfg = {};
		cfg = clone(cfg);
		PARSER_MEDIA_TYPE = SUPPORTED_PARSER_MEDIA_TYPES.indexOf(cfg.PARSER_MEDIA_TYPE) === -1 ? DEFAULT_PARSER_MEDIA_TYPE : cfg.PARSER_MEDIA_TYPE;
		transformCaseFunc = PARSER_MEDIA_TYPE === "application/xhtml+xml" ? stringToString : stringToLowerCase;
		ALLOWED_TAGS = _resolveSetOption(cfg, "ALLOWED_TAGS", DEFAULT_ALLOWED_TAGS, { transform: transformCaseFunc });
		ALLOWED_ATTR = _resolveSetOption(cfg, "ALLOWED_ATTR", DEFAULT_ALLOWED_ATTR, { transform: transformCaseFunc });
		ALLOWED_NAMESPACES = _resolveSetOption(cfg, "ALLOWED_NAMESPACES", DEFAULT_ALLOWED_NAMESPACES, { transform: stringToString });
		URI_SAFE_ATTRIBUTES = _resolveSetOption(cfg, "ADD_URI_SAFE_ATTR", DEFAULT_URI_SAFE_ATTRIBUTES, {
			transform: transformCaseFunc,
			base: DEFAULT_URI_SAFE_ATTRIBUTES
		});
		DATA_URI_TAGS = _resolveSetOption(cfg, "ADD_DATA_URI_TAGS", DEFAULT_DATA_URI_TAGS, {
			transform: transformCaseFunc,
			base: DEFAULT_DATA_URI_TAGS
		});
		FORBID_CONTENTS = _resolveSetOption(cfg, "FORBID_CONTENTS", DEFAULT_FORBID_CONTENTS, { transform: transformCaseFunc });
		FORBID_TAGS = _resolveSetOption(cfg, "FORBID_TAGS", create(null), { transform: transformCaseFunc });
		FORBID_ATTR = _resolveSetOption(cfg, "FORBID_ATTR", create(null), { transform: transformCaseFunc });
		USE_PROFILES = objectHasOwnProperty(cfg, "USE_PROFILES") ? cfg.USE_PROFILES && typeof cfg.USE_PROFILES === "object" ? clone(cfg.USE_PROFILES) : cfg.USE_PROFILES : false;
		ALLOW_ARIA_ATTR = cfg.ALLOW_ARIA_ATTR !== false;
		ALLOW_DATA_ATTR = cfg.ALLOW_DATA_ATTR !== false;
		ALLOW_UNKNOWN_PROTOCOLS = cfg.ALLOW_UNKNOWN_PROTOCOLS || false;
		ALLOW_SELF_CLOSE_IN_ATTR = cfg.ALLOW_SELF_CLOSE_IN_ATTR !== false;
		SAFE_FOR_TEMPLATES = cfg.SAFE_FOR_TEMPLATES || false;
		SAFE_FOR_XML = cfg.SAFE_FOR_XML !== false;
		WHOLE_DOCUMENT = cfg.WHOLE_DOCUMENT || false;
		RETURN_DOM = cfg.RETURN_DOM || false;
		RETURN_DOM_FRAGMENT = cfg.RETURN_DOM_FRAGMENT || false;
		RETURN_TRUSTED_TYPE = cfg.RETURN_TRUSTED_TYPE || false;
		FORCE_BODY = cfg.FORCE_BODY || false;
		SANITIZE_DOM = cfg.SANITIZE_DOM !== false;
		SANITIZE_NAMED_PROPS = cfg.SANITIZE_NAMED_PROPS || false;
		KEEP_CONTENT = cfg.KEEP_CONTENT !== false;
		IN_PLACE = cfg.IN_PLACE || false;
		IS_ALLOWED_URI$1 = isRegex(cfg.ALLOWED_URI_REGEXP) ? cfg.ALLOWED_URI_REGEXP : IS_ALLOWED_URI;
		NAMESPACE = typeof cfg.NAMESPACE === "string" ? cfg.NAMESPACE : HTML_NAMESPACE;
		MATHML_TEXT_INTEGRATION_POINTS = _resolveObjectOption(cfg, "MATHML_TEXT_INTEGRATION_POINTS", DEFAULT_MATHML_TEXT_INTEGRATION_POINTS);
		HTML_INTEGRATION_POINTS = _resolveObjectOption(cfg, "HTML_INTEGRATION_POINTS", DEFAULT_HTML_INTEGRATION_POINTS);
		const customElementHandling = _resolveObjectOption(cfg, "CUSTOM_ELEMENT_HANDLING", DEFAULT_CUSTOM_ELEMENT_HANDLING);
		CUSTOM_ELEMENT_HANDLING = create(null);
		if (objectHasOwnProperty(customElementHandling, "tagNameCheck") && isRegexOrFunction(customElementHandling.tagNameCheck)) CUSTOM_ELEMENT_HANDLING.tagNameCheck = customElementHandling.tagNameCheck;
		if (objectHasOwnProperty(customElementHandling, "attributeNameCheck") && isRegexOrFunction(customElementHandling.attributeNameCheck)) CUSTOM_ELEMENT_HANDLING.attributeNameCheck = customElementHandling.attributeNameCheck;
		if (objectHasOwnProperty(customElementHandling, "allowCustomizedBuiltInElements") && typeof customElementHandling.allowCustomizedBuiltInElements === "boolean") CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements = customElementHandling.allowCustomizedBuiltInElements;
		seal(CUSTOM_ELEMENT_HANDLING);
		if (SAFE_FOR_TEMPLATES) ALLOW_DATA_ATTR = false;
		if (RETURN_DOM_FRAGMENT) RETURN_DOM = true;
		if (USE_PROFILES) {
			if ((objectHasOwnProperty(cfg, "ALLOWED_TAGS") || objectHasOwnProperty(cfg, "ALLOWED_ATTR")) && typeof console !== "undefined" && typeof console.warn === "function") console.warn("DOMPurify: USE_PROFILES overrides ALLOWED_TAGS and ALLOWED_ATTR. Do not use these options together.");
			ALLOWED_TAGS = addToSet({}, text);
			ALLOWED_ATTR = create(null);
			if (USE_PROFILES.html === true) {
				addToSet(ALLOWED_TAGS, html$1);
				addToSet(ALLOWED_ATTR, html);
			}
			if (USE_PROFILES.svg === true) {
				addToSet(ALLOWED_TAGS, svg$1);
				addToSet(ALLOWED_ATTR, svg);
				addToSet(ALLOWED_ATTR, xml);
			}
			if (USE_PROFILES.svgFilters === true) {
				addToSet(ALLOWED_TAGS, svgFilters);
				addToSet(ALLOWED_ATTR, svg);
				addToSet(ALLOWED_ATTR, xml);
			}
			if (USE_PROFILES.mathMl === true) {
				addToSet(ALLOWED_TAGS, mathMl$1);
				addToSet(ALLOWED_ATTR, mathMl);
				addToSet(ALLOWED_ATTR, xml);
			}
		}
		extraTagCheck = null;
		extraAttrCheck = null;
		if (objectHasOwnProperty(cfg, "ADD_TAGS")) {
			if (typeof cfg.ADD_TAGS === "function") extraTagCheck = cfg.ADD_TAGS;
			else if (arrayIsArray(cfg.ADD_TAGS)) {
				if (ALLOWED_TAGS === DEFAULT_ALLOWED_TAGS) ALLOWED_TAGS = cloneSet(ALLOWED_TAGS);
				addToSet(ALLOWED_TAGS, cfg.ADD_TAGS, transformCaseFunc);
			}
		}
		if (objectHasOwnProperty(cfg, "ADD_ATTR")) {
			if (typeof cfg.ADD_ATTR === "function") extraAttrCheck = cfg.ADD_ATTR;
			else if (arrayIsArray(cfg.ADD_ATTR)) {
				if (ALLOWED_ATTR === DEFAULT_ALLOWED_ATTR) ALLOWED_ATTR = cloneSet(ALLOWED_ATTR);
				addToSet(ALLOWED_ATTR, cfg.ADD_ATTR, transformCaseFunc);
			}
		}
		if (objectHasOwnProperty(cfg, "ADD_FORBID_CONTENTS") && arrayIsArray(cfg.ADD_FORBID_CONTENTS)) {
			if (FORBID_CONTENTS === DEFAULT_FORBID_CONTENTS) FORBID_CONTENTS = cloneSet(FORBID_CONTENTS);
			addToSet(FORBID_CONTENTS, cfg.ADD_FORBID_CONTENTS, transformCaseFunc);
		}
		if (KEEP_CONTENT) ALLOWED_TAGS["#text"] = true;
		if (WHOLE_DOCUMENT) addToSet(ALLOWED_TAGS, [
			"html",
			"head",
			"body"
		]);
		if (ALLOWED_TAGS.table) {
			ALLOWED_TAGS.tbody = true;
			delete FORBID_TAGS.tbody;
		}
		if (cfg.TRUSTED_TYPES_POLICY) {
			if (typeof cfg.TRUSTED_TYPES_POLICY.createHTML !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createHTML\" hook.");
			if (typeof cfg.TRUSTED_TYPES_POLICY.createScriptURL !== "function") throw typeErrorCreate("TRUSTED_TYPES_POLICY configuration option must provide a \"createScriptURL\" hook.");
			const previousTrustedTypesPolicy = trustedTypesPolicy;
			trustedTypesPolicy = cfg.TRUSTED_TYPES_POLICY;
			try {
				emptyHTML = _createTrustedHTML("");
			} catch (error) {
				trustedTypesPolicy = previousTrustedTypesPolicy;
				throw error;
			}
		} else if (cfg.TRUSTED_TYPES_POLICY === null) {
			trustedTypesPolicy = void 0;
			emptyHTML = "";
		} else {
			if (trustedTypesPolicy === void 0) trustedTypesPolicy = _getDefaultTrustedTypesPolicy();
			if (trustedTypesPolicy && typeof emptyHTML === "string") emptyHTML = _createTrustedHTML("");
		}
		CONFIG = freeze(cfg);
	};
	const ALL_SVG_TAGS = addToSet({}, [
		...svg$1,
		...svgFilters,
		...svgDisallowed
	]);
	const ALL_MATHML_TAGS = addToSet({}, [...mathMl$1, ...mathMlDisallowed]);
	/**
	* Namespace rules for an element in the SVG namespace.
	*
	* @param tagName the element's lowercase tag name
	* @param parentNamespace the (possibly simulated) parent's namespace
	* @param parentTagName the parent's lowercase tag name
	* @returns true if a spec-compliant parser could produce this element
	*/
	const _checkSvgNamespace = function _checkSvgNamespace(tagName, parentNamespace, parentTagName) {
		if (parentNamespace === HTML_NAMESPACE) return tagName === "svg";
		if (parentNamespace === MATHML_NAMESPACE) return tagName === "svg" && (parentTagName === "annotation-xml" || MATHML_TEXT_INTEGRATION_POINTS[parentTagName]);
		return Boolean(ALL_SVG_TAGS[tagName]);
	};
	/**
	* Namespace rules for an element in the MathML namespace.
	*
	* @param tagName the element's lowercase tag name
	* @param parentNamespace the (possibly simulated) parent's namespace
	* @param parentTagName the parent's lowercase tag name
	* @returns true if a spec-compliant parser could produce this element
	*/
	const _checkMathMlNamespace = function _checkMathMlNamespace(tagName, parentNamespace, parentTagName) {
		if (parentNamespace === HTML_NAMESPACE) return tagName === "math";
		if (parentNamespace === SVG_NAMESPACE) return tagName === "math" && HTML_INTEGRATION_POINTS[parentTagName];
		return Boolean(ALL_MATHML_TAGS[tagName]);
	};
	/**
	* Namespace rules for an element in the HTML namespace.
	*
	* @param tagName the element's lowercase tag name
	* @param parentNamespace the (possibly simulated) parent's namespace
	* @param parentTagName the parent's lowercase tag name
	* @returns true if a spec-compliant parser could produce this element
	*/
	const _checkHtmlNamespace = function _checkHtmlNamespace(tagName, parentNamespace, parentTagName) {
		if (parentNamespace === SVG_NAMESPACE && !HTML_INTEGRATION_POINTS[parentTagName]) return false;
		if (parentNamespace === MATHML_NAMESPACE && !MATHML_TEXT_INTEGRATION_POINTS[parentTagName]) return false;
		return !ALL_MATHML_TAGS[tagName] && (COMMON_SVG_AND_HTML_ELEMENTS[tagName] || !ALL_SVG_TAGS[tagName]);
	};
	/**
	* @param element a DOM element whose namespace is being checked
	* @returns Return false if the element has a
	*  namespace that a spec-compliant parser would never
	*  return. Return true otherwise.
	*/
	const _checkValidNamespace = function _checkValidNamespace(element) {
		const elementNamespace = _readNamespaceURI(element);
		const tagName = stringToLowerCase(_readNodeName(element));
		const parentNode = getParentNode(element);
		let parentNamespace = NAMESPACE;
		let parentTagName = "template";
		if (parentNode && _readNodeType(parentNode) === NODE_TYPE.element) {
			parentNamespace = _readNamespaceURI(parentNode);
			parentTagName = stringToLowerCase(_readNodeName(parentNode));
		}
		if (!ALLOWED_NAMESPACES[elementNamespace]) return false;
		if (elementNamespace === SVG_NAMESPACE) return _checkSvgNamespace(tagName, parentNamespace, parentTagName);
		if (elementNamespace === MATHML_NAMESPACE) return _checkMathMlNamespace(tagName, parentNamespace, parentTagName);
		if (elementNamespace === HTML_NAMESPACE) return _checkHtmlNamespace(tagName, parentNamespace, parentTagName);
		return PARSER_MEDIA_TYPE === "application/xhtml+xml";
	};
	/**
	* _forceRemove
	*
	* @param node a DOM node
	*/
	const _forceRemove = function _forceRemove(node) {
		arrayPush(DOMPurify.removed, { element: node });
		inPlaceTree.unmarkVisited(node);
		const parentNode = node ? getParentNode(node) : null;
		if (!parentNode) throw typeErrorCreate("a node selected for removal could not be detached from its tree and cannot be safely returned; refusing to sanitize in place");
		removeChild(parentNode, node);
	};
	/**
	* Removes an Attr node as that exact node, without book-keeping. Name-based
	* removal lowercases the name in HTML documents and would miss a
	* case-preserved one such as `ONERROR`, so it is only the fallback for
	* clobbered or detached nodes.
	*
	* @param element the element to strip the attribute from
	* @param attribute the Attr node to remove
	* @param name the attribute's name, for the fallback path
	*/
	const _stripAttributeNode = function _stripAttributeNode(element, attribute, name) {
		try {
			removeAttributeNode(element, attribute);
		} catch (_) {
			try {
				element.removeAttribute(name);
			} catch (_) {}
		}
	};
	/**
	* Removes an attribute, preferably as its exact Attr node: name-based
	* removal lowercases the name in HTML documents and misses case-preserved
	* names, e.g. from imported XHTML.
	*
	* @param name an Attribute name
	* @param element a DOM node
	* @param attr the exact Attr node to remove, when the caller has it
	*/
	const _removeAttribute = function _removeAttribute(name, element, attr) {
		if (!attr) try {
			attr = element.getAttributeNode(name);
		} catch (_) {
			attr = null;
		}
		arrayPush(DOMPurify.removed, {
			attribute: attr || null,
			from: element
		});
		if (attr) _stripAttributeNode(element, attr, name);
		else try {
			element.removeAttribute(name);
		} catch (_) {}
		if (name === "is") {
			if (RETURN_DOM || RETURN_DOM_FRAGMENT) try {
				_forceRemove(element);
			} catch (_) {}
			else try {
				element.setAttribute(name, "");
			} catch (_) {}
		}
	};
	/**
	* Patch-linkage attributes (declarative partial updates): `patchsrc`
	* always, `for` everywhere except on <label> and <output>. Gated on
	* SAFE_FOR_XML. Shared by the IN_PLACE pre-pass and _isValidAttribute.
	*
	* @param lcName the transformCaseFunc'd attribute name
	* @param lcTag the transformCaseFunc'd tag name of the carrying element
	* @return true if the attribute is patch linkage and must be dropped
	*/
	const _isPatchLinkageAttribute = function _isPatchLinkageAttribute(lcName, lcTag) {
		if (!SAFE_FOR_XML) return false;
		if (lcName === "patchsrc") return true;
		return lcName === "for" && lcTag !== "label" && lcTag !== "output";
	};
	const inPlaceTree = createInPlaceSanitizer({
		getAttributes,
		getChildNodes,
		getParentNode,
		getShadowRoot,
		removeChild,
		MutationObserver,
		readNodeType: _readNodeType,
		readNodeName: _readNodeName,
		isDocumentFragment: (value) => _isDocumentFragment(value),
		stripAttributeNode: _stripAttributeNode,
		isPatchLinkageAttribute: _isPatchLinkageAttribute,
		transformCase: (name) => transformCaseFunc(name),
		isAllowedAttribute: (name) => Boolean(ALLOWED_ATTR[transformCaseFunc(name)]),
		isSafeForXml: () => SAFE_FOR_XML,
		getRemoved: () => DOMPurify.removed,
		createNodeIterator: (root) => _createNodeIterator(root),
		sanitizeNode(node, root) {
			_sanitizeNode(node, root);
		},
		runShadowNodeHooks(node) {
			_executeHooks(hooks.uponSanitizeShadowNode, node, null);
		}
	});
	/**
	* Takes the FORCE_BODY marker out again. Works on the real body: the walk
	* root is <html> under WHOLE_DOCUMENT, and for DOM input the body may be
	* replaced by the caller's own.
	*
	* @param body the body of the freshly parsed document
	*/
	const _removeForceBodyMarker = function _removeForceBodyMarker(body) {
		const marker = getChildNodes(body)[0];
		if (marker && stringToLowerCase(_readNodeName(marker)) === "remove") _forceRemove(marker);
	};
	/**
	* _initDocument
	*
	* @param dirty - a string of dirty markup
	* @return a DOM, filled with the dirty markup
	*/
	const _initDocument = function _initDocument(dirty) {
		let doc = null;
		let leadingWhitespace = null;
		if (FORCE_BODY) dirty = "<remove></remove>" + dirty;
		else {
			const matches = stringMatch(dirty, LEADING_WHITESPACE);
			leadingWhitespace = matches && matches[0];
		}
		if (PARSER_MEDIA_TYPE === "application/xhtml+xml" && NAMESPACE === HTML_NAMESPACE) dirty = "<html xmlns=\"http://www.w3.org/1999/xhtml\"><head></head><body>" + dirty + "</body></html>";
		const dirtyPayload = trustedTypesPolicy ? _createTrustedHTML(dirty) : dirty;
		if (NAMESPACE === HTML_NAMESPACE) try {
			doc = new DOMParser().parseFromString(dirtyPayload, PARSER_MEDIA_TYPE);
		} catch (_) {}
		if (!doc || !doc.documentElement) {
			doc = implementation.createDocument(NAMESPACE, "template", null);
			try {
				doc.documentElement.innerHTML = dirtyPayload;
			} catch (_) {}
		}
		const body = doc.body || doc.documentElement;
		if (FORCE_BODY) _removeForceBodyMarker(body);
		if (dirty && leadingWhitespace) body.insertBefore(document.createTextNode(leadingWhitespace), body.childNodes[0] || null);
		if (NAMESPACE === HTML_NAMESPACE) return getElementsByTagName.call(doc, WHOLE_DOCUMENT ? "html" : "body")[0];
		return WHOLE_DOCUMENT ? doc.documentElement : body;
	};
	/**
	* Creates a NodeIterator over `root`. ownerDocument is read through the
	* cached getter: a form child named "ownerDocument" shadows the direct
	* read and would make createNodeIterator throw.
	*
	* @param root The node to start traversing on.
	* @param characterDataOnly whether to skip elements
	* @return The created NodeIterator
	*/
	const _createNodeIterator = function _createNodeIterator(root) {
		let characterDataOnly = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : false;
		const doc = getOwnerDocument ? getOwnerDocument(root) : root.ownerDocument;
		return createNodeIterator.call(doc || root, root, (characterDataOnly ? 0 : NodeFilter.SHOW_ELEMENT) | NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_PROCESSING_INSTRUCTION | NodeFilter.SHOW_CDATA_SECTION, null);
	};
	/**
	* Replace template expression syntax (mustache, ERB, template
	* literal) with a space; shared by all SAFE_FOR_TEMPLATES scrub
	* sites. Order matters: mustache, then ERB, then template literal.
	*
	* @param value the string to scrub
	* @returns the scrubbed string
	*/
	const _stripTemplateExpressions = function _stripTemplateExpressions(value) {
		value = stringReplace(value, MUSTACHE_EXPR$1, " ");
		value = stringReplace(value, ERB_EXPR$1, " ");
		value = stringReplace(value, TMPLIT_EXPR$1, " ");
		return value;
	};
	/**
	* Strips template expressions from the character data under `node`,
	* template contents included. Runs after the walk, since an expression can
	* also form when a removed element leaves two text nodes adjacent. Works on
	* the nodes rather than on markup, which keeps node references intact and
	* sees `<%` unescaped. Attribute values are handled in _sanitizeAttributes.
	*
	* @param node The root element whose character data should be scrubbed.
	*/
	const _scrubTemplateExpressions2 = function _scrubTemplateExpressions(node) {
		var _node$querySelectorAl;
		_scrubOwnCharacterData(node);
		const templates = (_node$querySelectorAl = node.querySelectorAll) === null || _node$querySelectorAl === void 0 ? void 0 : _node$querySelectorAl.call(node, "template");
		if (templates) arrayForEach(templates, (tmpl) => {
			if (_isDocumentFragment(tmpl.content)) _scrubTemplateExpressions2(tmpl.content);
		});
	};
	const TABLE_STRUCTURE = "table,tbody,thead,tfoot,tr,colgroup";
	const TABLE_REORDERING_PARTS = "caption caption,caption col,caption colgroup,caption tbody,caption td,caption tfoot,caption th,caption thead,caption tr,td caption,td col,td colgroup,td tbody,td td,td tfoot,td th,td thead,td tr,th caption,th col,th colgroup,th tbody,th td,th tfoot,th th,th thead,th tr";
	const TABLE_CONTENT = addToSet({}, [
		"caption",
		"colgroup",
		"col",
		"thead",
		"tbody",
		"tfoot",
		"tr",
		"td",
		"th",
		"style",
		"script",
		"template"
	]);
	/**
	* Moves content the HTML parser would foster-parent to where it would put
	* it: in front of the table. Only a tree the parser did not build, or one
	* changed after the parse, holds such content. Without this, a reparse
	* reorders the text and can join fragments that were not neighbours.
	*
	* @param root The root whose tables should be checked.
	*/
	const _fosterTableContent = function _fosterTableContent(root) {
		var _root$querySelectorAl;
		if (PARSER_MEDIA_TYPE === "application/xhtml+xml") return;
		const structures = (_root$querySelectorAl = root.querySelectorAll) === null || _root$querySelectorAl === void 0 ? void 0 : _root$querySelectorAl.call(root, TABLE_STRUCTURE);
		if (!structures || structures.length === 0) return;
		arrayForEach(structures, (structure) => {
			arrayForEach(arraySlice(getChildNodes(structure)), (child) => {
				const nodeType = _readNodeType(child);
				if (!(nodeType === NODE_TYPE.text ? regExpTest(NON_WHITESPACE, child.data) : nodeType === NODE_TYPE.element && !TABLE_CONTENT[stringToLowerCase(_readNodeName(child))])) return;
				let table = structure;
				while (table && stringToLowerCase(_readNodeName(table)) !== "table") table = table === root ? null : getParentNode(table);
				const tableParent = table && table !== root ? getParentNode(table) : null;
				if (tableParent) try {
					tableParent.insertBefore(child, table);
				} catch (_) {}
			});
		});
	};
	/**
	* Whether a table part sits inside a cell or caption with no table between,
	* a shape the parser repairs by closing the cell or caption and moving the
	* text that follows.
	*
	* @param root The root whose table nesting should be checked.
	* @return true if the parser would reorder table content on a reparse
	*/
	const _tablePartReorders = function _tablePartReorders(root) {
		var _root$querySelectorAl2;
		if (PARSER_MEDIA_TYPE === "application/xhtml+xml") return false;
		const parts = (_root$querySelectorAl2 = root.querySelectorAll) === null || _root$querySelectorAl2 === void 0 ? void 0 : _root$querySelectorAl2.call(root, TABLE_REORDERING_PARTS);
		if (!parts || parts.length === 0) return false;
		let reorders = false;
		arrayForEach(parts, (part) => {
			if (reorders) return;
			const parent = getParentNode(part);
			const nearest = parent && _readNodeType(parent) === NODE_TYPE.element ? closest(parent, "table,caption,td,th") : null;
			if (nearest && stringToLowerCase(_readNodeName(nearest)) !== "table") reorders = true;
		});
		return reorders;
	};
	const MARKER_TAIL_CHARS = "{}%$<";
	const MARKER_HEAD_CHARS = "{}%>";
	/**
	* Whether any two text nodes could complete a marker if reordering brought
	* them together.
	*
	* @param trailing characters ending text nodes
	* @param leading characters starting text nodes
	* @return true if a marker pair is possible
	*/
	const _mayFormMarker = function _mayFormMarker(trailing, leading) {
		return stringIndexOf(trailing, "{") !== -1 && stringIndexOf(leading, "{") !== -1 || stringIndexOf(trailing, "}") !== -1 && stringIndexOf(leading, "}") !== -1 || stringIndexOf(trailing, "$") !== -1 && stringIndexOf(leading, "{") !== -1 || stringIndexOf(trailing, "<") !== -1 && stringIndexOf(leading, "%") !== -1 || stringIndexOf(trailing, "%") !== -1 && stringIndexOf(leading, ">") !== -1;
	};
	/**
	* Normalizes `node` and strips template expressions from its own character
	* data. Template contents and shadow roots are not entered, their own
	* _sanitizeShadowDOM call scrubs them.
	*
	* @param node The root whose own character data should be scrubbed.
	*/
	const _scrubOwnCharacterData = function _scrubOwnCharacterData(node) {
		_fosterTableContent(node);
		node.normalize();
		const walker = _createNodeIterator(node, true);
		let previousText = null;
		const trailingHalfNodes = [];
		let trailingChars = "";
		let leadingChars = "";
		let currentNode = walker.nextNode();
		while (currentNode) {
			let data = currentNode.data;
			if (regExpTest(NUL, data)) {
				data = stringReplace(data, NUL, "");
				currentNode.data = data;
			}
			if (regExpTest(TMPL_MARKER, data)) {
				data = _stripTemplateExpressions(data);
				currentNode.data = data;
			}
			if (data && _readNodeType(currentNode) === NODE_TYPE.text) {
				const first = data[0];
				const last = data.slice(-1);
				if (stringIndexOf(MARKER_TAIL_CHARS, last) !== -1) {
					trailingChars += last;
					arrayPush(trailingHalfNodes, currentNode);
				}
				if (stringIndexOf(MARKER_HEAD_CHARS, first) !== -1) leadingChars += first;
				if (previousText) {
					const tail = previousText.data;
					const boundary = tail[tail.length - 1] + data[0];
					if (regExpTest(TMPL_MARKER, boundary)) previousText.data = _stripTemplateExpressions(tail + data[0]);
				}
				previousText = currentNode;
			}
			currentNode = walker.nextNode();
		}
		if (_mayFormMarker(trailingChars, leadingChars) && _tablePartReorders(node)) arrayForEach(trailingHalfNodes, (textNode) => {
			textNode.data = stringReplace(textNode.data, TMPL_MARKER_TRAILING, "");
		});
	};
	/**
	* Detects DOM clobbering on a form, the only element whose named children
	* shadow its own properties. Each probe compares a direct read with what
	* the property has to be.
	*
	* @param element element to check for clobbering attacks
	* @return true if clobbered, false if safe
	*/
	const _isClobbered = function _isClobbered(element) {
		const realTagName = getNodeName ? getNodeName(element) : null;
		if (typeof realTagName !== "string") return false;
		if (transformCaseFunc(realTagName) !== "form") return false;
		return typeof element.nodeName !== "string" || typeof element.textContent !== "string" || typeof element.removeChild !== "function" || element.attributes !== getAttributes(element) || typeof element.removeAttribute !== "function" || typeof element.removeAttributeNode !== "function" || typeof element.getAttributeNode !== "function" || typeof element.setAttribute !== "function" || typeof element.namespaceURI !== "string" || typeof element.insertBefore !== "function" || typeof element.hasChildNodes !== "function" || element.nodeType !== getNodeType(element) || element.childNodes !== getChildNodes(element);
	};
	/**
	* Reads nodeType through the cached getter, so the result holds for nodes
	* from any realm (GHSA-4w3q-35jp-p934) and cannot be clobbered.
	*
	* @param value anything
	* @return the node type, or null if value is not a DOM node
	*/
	const _nodeTypeOf = function _nodeTypeOf(value) {
		if (!getNodeType || typeof value !== "object" || value === null) return null;
		try {
			const nodeType = getNodeType(value);
			return typeof nodeType === "number" ? nodeType : null;
		} catch (_) {
			return null;
		}
	};
	const _isDocumentFragment = function _isDocumentFragment(value) {
		return _nodeTypeOf(value) === NODE_TYPE.documentFragment;
	};
	const _isNode = function _isNode(value) {
		return _nodeTypeOf(value) !== null;
	};
	function _executeHooks(hooks, currentNode, data) {
		if (hooks.length === 0) return;
		arrayForEach(hooks, (hook) => {
			hook.call(DOMPurify, currentNode, data, CONFIG);
		});
	}
	/**
	* Elements in a state the HTML parser never produces: a void element with
	* children, a text-only element with an element child or, for literal-text
	* elements, with markup-like text. See VOID_ELEMENTS, LITERAL_TEXT_ELEMENTS
	* and ESCAPABLE_TEXT_ELEMENTS. Reads textContent, as an XML document
	* escapes innerHTML. Elements only: a processing instruction's nodeName is
	* its target and can collide with these names.
	*
	* @param currentNode the element to inspect
	* @param tagName the element's transformCaseFunc'd tag name
	* @return true if the element must be removed
	*/
	const _isMalformedElement = function _isMalformedElement(currentNode, tagName) {
		const isVoid = Boolean(VOID_ELEMENTS[tagName]);
		const literal = Boolean(LITERAL_TEXT_ELEMENTS[tagName]);
		if (!isVoid && !literal && !ESCAPABLE_TEXT_ELEMENTS[tagName]) return false;
		if (_readNamespaceURI(currentNode) !== HTML_NAMESPACE) return false;
		if (isVoid) return currentNode.hasChildNodes();
		if (_isNode(currentNode.firstElementChild)) return true;
		return literal && typeof currentNode.textContent === "string" && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent);
	};
	/**
	* Structural-threat checks that condemn a node regardless of the
	* allowlists: mXSS via namespace confusion, risky CSS construction,
	* processing instructions, markup-bearing comments. Pure predicate;
	* the caller removes. Check order is load-bearing.
	*
	* @param currentNode the node to inspect
	* @param tagName the node's transformCaseFunc'd tag name
	* @param nodeType the node's type, read through the cached getter
	* @param root the current walk root
	* @return true if the node must be removed
	*/
	const _isUnsafeNode = function _isUnsafeNode(currentNode, tagName, nodeType, root) {
		if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && !(tagName === "body" && getParentNode(currentNode) === root) && currentNode.hasChildNodes() && !_isNode(currentNode.firstElementChild) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.innerHTML)) return true;
		if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && _isMalformedElement(currentNode, tagName)) return true;
		if (nodeType === NODE_TYPE.processingInstruction) return true;
		if (SAFE_FOR_XML && nodeType === NODE_TYPE.comment && regExpTest(COMMENT_UNSAFE, currentNode.data)) return true;
		return false;
	};
	/**
	* Evaluate a CUSTOM_ELEMENT_HANDLING check (a RegExp or a predicate
	* function, per the validation in _parseConfig) against a name.
	* Additional arguments are forwarded to predicate functions - the
	* attributeNameCheck predicate receives the tag name as its second
	* argument. A null/absent check never matches.
	*
	* @param check the configured tagNameCheck / attributeNameCheck value
	* @param name the name to test
	* @param args extra arguments forwarded to a predicate function
	* @return true if the check matches the name
	*/
	const _matchesNameCheck = function _matchesNameCheck(check, name) {
		if (check instanceof RegExp) return regExpTest(check, name);
		if (check instanceof Function) {
			for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2; _key < _len; _key++) args[_key - 2] = arguments[_key];
			return Boolean(check(name, ...args));
		}
		return false;
	};
	/**
	* Handles a node whose tag is forbidden or not allowlisted: hoists its
	* content per KEEP_CONTENT and removes it. The one exception is a custom
	* element allowed via CUSTOM_ELEMENT_HANDLING, which is kept.
	*
	* @param currentNode the disallowed node
	* @param tagName the node's transformCaseFunc'd tag name
	* @return true if the node was removed, false if kept
	*/
	const _sanitizeDisallowedNode = function _sanitizeDisallowedNode(currentNode, tagName, root) {
		if (!FORBID_TAGS[tagName] && _isBasicCustomElement(tagName) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, tagName)) return false;
		if (KEEP_CONTENT && !FORBID_CONTENTS[tagName] && !FORBID_CONTENTS[stringToLowerCase(tagName)]) {
			const parentNode = getParentNode(currentNode);
			const childNodes = getChildNodes(currentNode);
			if (childNodes && parentNode && currentNode !== root) {
				const childCount = childNodes.length;
				for (let i = childCount - 1; i >= 0; --i) parentNode.insertBefore(childNodes[i], getNextSibling(currentNode));
			}
		}
		_forceRemove(currentNode);
		return true;
	};
	/**
	* Forks an allowlist off its shared binding (the instance default or the
	* setConfig() capture) before a hook sees it, so a hook's widening stays
	* within the call. A set that is already call-local is returned as is.
	*
	* @param hookList the uponSanitize* hook array for this event
	* @param set the current ALLOWED_TAGS / ALLOWED_ATTR binding
	* @param defaultSet the per-instance DEFAULT_ALLOWED_* constant
	* @param setConfigSet the captured setConfig() binding, or null
	* @return a call-local clone if a hook is present and set is still shared,
	*   else set unchanged
	*/
	const _forkSharedAllowlist = function _forkSharedAllowlist(hookList, set, defaultSet, setConfigSet) {
		if (hookList.length === 0) return set;
		return set === defaultSet || set === setConfigSet ? cloneSet(set) : set;
	};
	/**
	* A hook may have detached the node it was called for. If so, treat it as
	* removed and stop processing it; the walk root is exempt. On the IN_PLACE
	* path the detached subtree is neutralized right away.
	*
	* @param currentNode the node a hook may have detached
	* @param root the current walk root
	* @return true if the node was detached
	*/
	const _handleHookDetachedNode = function _handleHookDetachedNode(currentNode, root) {
		if (currentNode === root || getParentNode(currentNode) !== null) return false;
		if (IN_PLACE) inPlaceTree.neutralizeSubtree(currentNode);
		inPlaceTree.unmarkVisited(currentNode);
		return true;
	};
	/**
	* _sanitizeElements
	*
	* @protect nodeName
	* @protect textContent
	* @protect removeChild
	* @param currentNode to check for permission to exist
	* @return true if node was killed, false if left alive
	*/
	const _sanitizeElements = function _sanitizeElements(currentNode, root) {
		inPlaceTree.markVisited(currentNode);
		_executeHooks(hooks.beforeSanitizeElements, currentNode, null);
		if (_handleHookDetachedNode(currentNode, root)) return true;
		if (_isClobbered(currentNode)) {
			_forceRemove(currentNode);
			return true;
		}
		const tagName = transformCaseFunc(_readNodeName(currentNode));
		const nodeType = _readNodeType(currentNode);
		ALLOWED_TAGS = _forkSharedAllowlist(hooks.uponSanitizeElement, ALLOWED_TAGS, DEFAULT_ALLOWED_TAGS, SET_CONFIG_ALLOWED_TAGS);
		_executeHooks(hooks.uponSanitizeElement, currentNode, {
			tagName,
			allowedTags: ALLOWED_TAGS
		});
		if (_handleHookDetachedNode(currentNode, root)) return true;
		if (_isUnsafeNode(currentNode, tagName, nodeType, root)) {
			_forceRemove(currentNode);
			return true;
		}
		if ((FORBID_TAGS[tagName] || !ALLOWED_TAGS[tagName] && !(extraTagCheck && extraTagCheck(tagName))) && _sanitizeDisallowedNode(currentNode, tagName, root)) return true;
		if (nodeType === NODE_TYPE.element && !_checkValidNamespace(currentNode)) {
			_forceRemove(currentNode);
			return true;
		}
		if ((tagName === "noscript" || tagName === "noembed" || tagName === "noframes") && regExpTest(FALLBACK_TAG_CLOSE, currentNode.innerHTML)) {
			_forceRemove(currentNode);
			return true;
		}
		if (SAFE_FOR_TEMPLATES && nodeType === NODE_TYPE.text) {
			const text = currentNode.textContent;
			const content = _stripTemplateExpressions(text);
			if (text !== content) {
				arrayPush(DOMPurify.removed, { element: currentNode.cloneNode() });
				currentNode.textContent = content;
			}
		}
		_executeHooks(hooks.afterSanitizeElements, currentNode, null);
		return _handleHookDetachedNode(currentNode, root);
	};
	/**
	* _isValidAttribute
	*
	* @param lcTag Lowercase tag name of containing element.
	* @param lcName Lowercase attribute name.
	* @param value Attribute value.
	* @return Returns true if `value` is valid, otherwise false.
	*/
	const _isValidAttribute = function _isValidAttribute(lcTag, lcName, value) {
		if (FORBID_ATTR[lcName]) return false;
		if (_isPatchLinkageAttribute(lcName, lcTag)) return false;
		if (SANITIZE_DOM && (lcName === "id" || lcName === "name") && (value in document || value in formElement)) return false;
		if (ALLOW_DATA_ATTR && regExpTest(DATA_ATTR$1, lcName)) return true;
		if (ALLOW_ARIA_ATTR && regExpTest(ARIA_ATTR$1, lcName)) return true;
		if (!(ALLOWED_ATTR[lcName] || extraAttrCheck && extraAttrCheck(lcName, lcTag))) return _isBasicCustomElement(lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.attributeNameCheck, lcName, lcTag) || lcName === "is" && CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, value);
		if (URI_SAFE_ATTRIBUTES[lcName]) return true;
		const compactValue = stringReplace(value, ATTR_WHITESPACE$1, "");
		if (regExpTest(IS_ALLOWED_URI$1, compactValue)) return true;
		if ((lcName === "src" || lcName === "xlink:href" || lcName === "href") && lcTag !== "script" && stringIndexOf(value, "data:") === 0 && DATA_URI_TAGS[lcTag]) return true;
		if (ALLOW_UNKNOWN_PROTOCOLS && !regExpTest(IS_SCRIPT_OR_DATA$1, compactValue)) return true;
		return !value;
	};
	const RESERVED_CUSTOM_ELEMENT_NAMES = addToSet({}, [
		"annotation-xml",
		"color-profile",
		"font-face",
		"font-face-format",
		"font-face-name",
		"font-face-src",
		"font-face-uri",
		"missing-glyph"
	]);
	/**
	* _isBasicCustomElement
	* checks if at least one dash is included in tagName, and it's not the first char
	* for more sophisticated checking see https://github.com/sindresorhus/validate-element-name
	*
	* @param tagName name of the tag of the node to sanitize
	* @returns Returns true if the tag name meets the basic criteria for a custom element, otherwise false.
	*/
	const _isBasicCustomElement = function _isBasicCustomElement(tagName) {
		return !RESERVED_CUSTOM_ELEMENT_NAMES[stringToLowerCase(tagName)] && regExpTest(CUSTOM_ELEMENT$1, tagName);
	};
	/**
	* Wrap an attribute value in the matching Trusted Types object when
	* the active policy requires it. Namespaced attributes pass through
	* unchanged (no TT support yet, see
	* https://bugs.chromium.org/p/chromium/issues/detail?id=1305293).
	*
	* @param lcTag lowercase tag name of the containing element
	* @param lcName lowercase attribute name
	* @param namespaceURI the attribute's namespace, if any
	* @param value the attribute value to wrap
	* @return the value, wrapped when Trusted Types demand it
	*/
	const _applyTrustedTypesToAttribute = function _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value) {
		if (trustedTypesPolicy && typeof trustedTypes === "object" && typeof trustedTypes.getAttributeType === "function" && !namespaceURI) switch (trustedTypes.getAttributeType(lcTag, lcName)) {
			case "TrustedHTML": return _createTrustedHTML(value);
			case "TrustedScriptURL": return _createTrustedScriptURL(value);
		}
		return value;
	};
	/**
	* Writes a changed attribute value back. If the new value clobbers, the
	* element is removed; if the write fails, the attribute is.
	*
	* @param currentNode the element carrying the attribute
	* @param name the attribute name as present on the element
	* @param namespaceURI the attribute's namespace, if any
	* @param value the new attribute value
	* @return true if the value was written without introducing clobbering
	*/
	const _setAttributeValue = function _setAttributeValue(currentNode, name, namespaceURI, value) {
		try {
			if (namespaceURI) currentNode.setAttributeNS(namespaceURI, name, value);
			else currentNode.setAttribute(name, value);
			if (_isClobbered(currentNode)) {
				_forceRemove(currentNode);
				return false;
			}
			return true;
		} catch (_) {
			_removeAttribute(name, currentNode);
			return false;
		}
	};
	/**
	* Value checks that apply before a hook can force-keep an attribute. Also
	* used by isValidAttribute(), so it never approves a value that sanitize()
	* would strip.
	*
	* @param name the attribute name as found on the node (case preserved)
	* @param value the attribute value
	* @returns true if the attribute must be removed because of its value
	*/
	const _isUnsafeAttributeValue = function _isUnsafeAttributeValue(name, value) {
		if (SAFE_FOR_XML && regExpTest(ATTR_VALUE_BREAKOUT, value)) return true;
		return stringToLowerCase(name) === "attributename" && stringIndexOf(value, "href") !== -1;
	};
	/**
	* _sanitizeAttributes
	*
	* @protect attributes
	* @protect nodeName
	* @protect removeAttribute
	* @protect setAttribute
	*
	* @param currentNode to sanitize
	* @param root the current walk root
	*/
	const _sanitizeAttributes = function _sanitizeAttributes(currentNode, root) {
		_executeHooks(hooks.beforeSanitizeAttributes, currentNode, null);
		if (_handleHookDetachedNode(currentNode, root)) return;
		const attributes = _readAttributes(currentNode);
		if (!attributes || _isClobbered(currentNode)) return;
		ALLOWED_ATTR = _forkSharedAllowlist(hooks.uponSanitizeAttribute, ALLOWED_ATTR, DEFAULT_ALLOWED_ATTR, SET_CONFIG_ALLOWED_ATTR);
		const hookEvent = {
			attrName: "",
			attrValue: "",
			keepAttr: true,
			allowedAttributes: ALLOWED_ATTR,
			forceKeepAttr: void 0
		};
		let l = attributes.length;
		const lcTag = transformCaseFunc(_readNodeName(currentNode));
		while (l--) {
			const attr = attributes[l];
			if (!attr) continue;
			const name = attr.name, namespaceURI = attr.namespaceURI, attrValue = attr.value;
			const lcName = transformCaseFunc(name);
			const initValue = attrValue;
			let value = name === "value" ? initValue : stringTrim(initValue);
			let recreatedNamedProp = false;
			hookEvent.attrName = lcName;
			hookEvent.attrValue = value;
			hookEvent.keepAttr = true;
			hookEvent.forceKeepAttr = void 0;
			_executeHooks(hooks.uponSanitizeAttribute, currentNode, hookEvent);
			value = hookEvent.attrValue;
			if (SANITIZE_NAMED_PROPS && (lcName === "id" || lcName === "name") && stringIndexOf(value, SANITIZE_NAMED_PROPS_PREFIX) !== 0) {
				_removeAttribute(name, currentNode, attr);
				value = SANITIZE_NAMED_PROPS_PREFIX + value;
				recreatedNamedProp = true;
			}
			if (_isUnsafeAttributeValue(name, value)) {
				_removeAttribute(name, currentNode, attr);
				continue;
			}
			if (hookEvent.forceKeepAttr) continue;
			if (!hookEvent.keepAttr) {
				_removeAttribute(name, currentNode, attr);
				continue;
			}
			if (!ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value)) {
				_removeAttribute(name, currentNode, attr);
				continue;
			}
			if (SAFE_FOR_TEMPLATES) value = _stripTemplateExpressions(value);
			if (!_isValidAttribute(lcTag, lcName, value)) {
				_removeAttribute(name, currentNode, attr);
				continue;
			}
			value = _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value);
			if (value !== initValue) {
				if (_setAttributeValue(currentNode, name, namespaceURI, value) && recreatedNamedProp) arrayPop(DOMPurify.removed);
			}
		}
		_executeHooks(hooks.afterSanitizeAttributes, currentNode, null);
		_handleHookDetachedNode(currentNode, root);
	};
	/**
	* Sanitizes one node: the node itself, its attributes and, for a
	* template, its content.
	*
	* @param node the node to sanitize
	* @param root the current walk root
	*/
	const _sanitizeNode = function _sanitizeNode(node, root) {
		_sanitizeElements(node, root);
		_sanitizeAttributes(node, root);
		if (_isDocumentFragment(node.content)) _sanitizeShadowDOM2(node.content);
	};
	/**
	* The engine copies the selected <option> into <selectedcontent>, and
	* copies it again whenever the walk changes the selection, e.g. by removing
	* a wrapper around the option. A copy made after the walk passed
	* <selectedcontent> holds whatever the option held at that moment, so
	* every surviving copy gets a pass of its own once the walk is done.
	* Nothing to do unless a configuration allows the element; IN_PLACE has
	* its own handling, see in-place.ts.
	*
	* @param root the walk root or a template's content
	*/
	const _sanitizeMirrorCopies = function _sanitizeMirrorCopies(root) {
		var _root$querySelectorAl3;
		if (!ALLOWED_TAGS.selectedcontent && !extraTagCheck) return;
		const mirrors = (_root$querySelectorAl3 = root.querySelectorAll) === null || _root$querySelectorAl3 === void 0 ? void 0 : _root$querySelectorAl3.call(root, "selectedcontent");
		if (!mirrors || mirrors.length === 0) return;
		arrayForEach(arraySlice(mirrors), (mirror) => {
			const iterator = _createNodeIterator(mirror);
			let node = iterator.nextNode();
			while (node = iterator.nextNode()) _sanitizeNode(node, mirror);
		});
	};
	const _isSanitizedShadowRoot = function _isSanitizedShadowRoot(shadowRoot) {
		return SANITIZED_SHADOW_ROOTS !== null && setHas(SANITIZED_SHADOW_ROOTS, shadowRoot);
	};
	/**
	* _sanitizeShadowDOM
	*
	* @param fragment to iterate over recursively
	*/
	const _sanitizeShadowDOM2 = function _sanitizeShadowDOM(fragment) {
		if (SANITIZED_SHADOW_ROOTS) setAdd(SANITIZED_SHADOW_ROOTS, fragment);
		let shadowNode = null;
		const shadowIterator = _createNodeIterator(fragment);
		_executeHooks(hooks.beforeSanitizeShadowDOM, fragment, null);
		while (shadowNode = shadowIterator.nextNode()) {
			_executeHooks(hooks.uponSanitizeShadowNode, shadowNode, null);
			_sanitizeNode(shadowNode, fragment);
			if (_readNodeType(shadowNode) === NODE_TYPE.element) {
				const innerSr = getShadowRoot(shadowNode);
				if (_isDocumentFragment(innerSr) && !_isSanitizedShadowRoot(innerSr)) {
					_sanitizeAttachedShadowRoots(innerSr);
					_sanitizeShadowDOM2(innerSr);
				}
			}
		}
		_sanitizeMirrorCopies(fragment);
		if (SAFE_FOR_TEMPLATES) _scrubOwnCharacterData(fragment);
		_executeHooks(hooks.afterSanitizeShadowDOM, fragment, null);
	};
	/**
	* Sanitizes every attached shadow root under `root`, since the node
	* iterator does not enter shadow trees. Needed for IN_PLACE input and for
	* DOM input whose clonable shadow roots were copied by importNode().
	*
	* @param root the subtree root to walk for attached shadow roots
	*/
	const _sanitizeAttachedShadowRoots = function _sanitizeAttachedShadowRoots(root) {
		const stack = [{
			node: root,
			shadow: null
		}];
		while (stack.length > 0) {
			const item = stack.pop();
			if (item.shadow) {
				if (!_isSanitizedShadowRoot(item.shadow)) _sanitizeShadowDOM2(item.shadow);
				continue;
			}
			const node = item.node;
			const isElement = _readNodeType(node) === NODE_TYPE.element;
			const childNodes = getChildNodes(node);
			if (childNodes) for (let i = childNodes.length - 1; i >= 0; --i) stack.push({
				node: childNodes[i],
				shadow: null
			});
			if (isElement) {
				const rootName = getNodeName ? getNodeName(node) : null;
				if (typeof rootName === "string" && transformCaseFunc(rootName) === "template") {
					const content = node.content;
					if (_isDocumentFragment(content)) stack.push({
						node: content,
						shadow: null
					});
				}
			}
			if (isElement) {
				const sr = getShadowRoot(node);
				if (_isDocumentFragment(sr)) stack.push({
					node: null,
					shadow: sr
				}, {
					node: sr,
					shadow: null
				});
			}
		}
	};
	const _sanitize = function _sanitize(dirty) {
		let cfg = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {};
		let body = null;
		let importedNode = null;
		let currentNode = null;
		let returnNode = null;
		if (!dirty) dirty = "";
		if (typeof dirty !== "string" && !_isNode(dirty)) {
			dirty = stringifyValue(dirty);
			if (typeof dirty !== "string") throw typeErrorCreate("dirty is not a string, aborting");
		}
		if (!DOMPurify.isSupported) return dirty;
		if (SET_CONFIG) {
			ALLOWED_TAGS = SET_CONFIG_ALLOWED_TAGS;
			ALLOWED_ATTR = SET_CONFIG_ALLOWED_ATTR;
		} else _parseConfig(cfg);
		ACTIVE_CONFIG = CONFIG;
		DOMPurify.removed = [];
		const inPlace = IN_PLACE && typeof dirty !== "string" && _isNode(dirty);
		let inPlaceNodes = [];
		const outerTracking = inPlaceTree.saveTracking();
		SANITIZED_SHADOW_ROOTS = _isNode(dirty) ? setCreate() : null;
		if (inPlace) {
			inPlaceTree.neutralizePatchLinkage(dirty);
			inPlaceNodes = inPlaceTree.collectLiveNodes(dirty);
			const nn = _readNodeName(dirty);
			if (typeof nn === "string") {
				const tagName = transformCaseFunc(nn);
				if (!ALLOWED_TAGS[tagName] || FORBID_TAGS[tagName]) {
					inPlaceTree.failClosed(dirty, inPlaceNodes);
					throw typeErrorCreate("root node is forbidden and cannot be sanitized in-place");
				}
			}
			if (_isClobbered(dirty)) {
				inPlaceTree.failClosed(dirty, inPlaceNodes);
				throw typeErrorCreate("root node is clobbered and cannot be sanitized in-place");
			}
			inPlaceTree.startTracking();
		} else if (_isNode(dirty)) {
			body = _initDocument("<!---->");
			const scratchDocument = body.ownerDocument;
			importedNode = scratchDocument.importNode(dirty, true);
			const isHtmlElement = importedNode.nodeType === NODE_TYPE.element && _readNamespaceURI(importedNode) === HTML_NAMESPACE;
			if (isHtmlElement && scratchDocument.body && importedNode.nodeName === "BODY") {
				scratchDocument.documentElement.replaceChild(importedNode, scratchDocument.body);
				body = importedNode;
			} else if (isHtmlElement && importedNode.nodeName === "HTML") {
				scratchDocument.replaceChild(importedNode, scratchDocument.documentElement);
				body = importedNode;
			} else body.appendChild(importedNode);
			_sanitizeAttachedShadowRoots(body);
		} else {
			if (!RETURN_DOM && !SAFE_FOR_TEMPLATES && !WHOLE_DOCUMENT && dirty.indexOf("<") === -1) return _signOutput(dirty);
			body = _initDocument(dirty);
			if (!body) return RETURN_DOM ? null : RETURN_TRUSTED_TYPE ? emptyHTML : "";
		}
		const walkRoot = inPlace ? dirty : body;
		let mirrorObserver = null;
		try {
			if (inPlace) {
				mirrorObserver = inPlaceTree.observeMirrorTargets(inPlaceNodes);
				_sanitizeAttachedShadowRoots(dirty);
			}
			const nodeIterator = _createNodeIterator(walkRoot);
			while (currentNode = nodeIterator.nextNode()) _sanitizeNode(currentNode, walkRoot);
			if (inPlace) inPlaceTree.sanitizeUnvisitedNodes(dirty, inPlaceNodes);
			else _sanitizeMirrorCopies(body);
		} catch (error) {
			if (inPlace) inPlaceTree.failClosed(dirty, inPlaceNodes);
			throw error;
		} finally {
			if (mirrorObserver) inPlaceTree.neutralizeMirrorCopies(mirrorObserver);
			inPlaceTree.restoreTracking(outerTracking);
		}
		if (inPlace) {
			if (inPlaceTree.neutralizeDiscarded(dirty, inPlaceNodes)) throw typeErrorCreate("a node selected for removal could not be safely returned; refusing to sanitize in place");
			if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(dirty);
			return dirty;
		}
		if (RETURN_DOM) {
			if (SAFE_FOR_TEMPLATES) _scrubTemplateExpressions2(body);
			if (RETURN_DOM_FRAGMENT) {
				returnNode = createDocumentFragment.call(body.ownerDocument);
				while (body.firstChild) returnNode.appendChild(body.firstChild);
			} else returnNode = body;
			if (ALLOWED_ATTR.shadowroot || ALLOWED_ATTR.shadowrootmode) returnNode = importNode.call(originalDocument, returnNode, true);
			return returnNode;
		}
		if (SAFE_FOR_TEMPLATES) _scrubOwnCharacterData(body);
		let serializedHTML = WHOLE_DOCUMENT ? body.outerHTML : body.innerHTML;
		if (WHOLE_DOCUMENT && ALLOWED_TAGS["!doctype"] && body.ownerDocument && body.ownerDocument.doctype && body.ownerDocument.doctype.name && regExpTest(DOCTYPE_NAME, body.ownerDocument.doctype.name)) serializedHTML = "<!DOCTYPE " + body.ownerDocument.doctype.name + ">\n" + serializedHTML;
		return _signOutput(serializedHTML);
	};
	DOMPurify.sanitize = function(dirty) {
		let cfg = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {};
		const outerConfig = ACTIVE_CONFIG;
		const outerTags = ALLOWED_TAGS;
		const outerAttr = ALLOWED_ATTR;
		const outerRemoved = DOMPurify.removed;
		const outerShadowRoots = SANITIZED_SHADOW_ROOTS;
		ACTIVE_CONFIG = null;
		try {
			return _sanitize(dirty, cfg);
		} finally {
			ACTIVE_CONFIG = outerConfig;
			SANITIZED_SHADOW_ROOTS = outerShadowRoots;
			if (outerConfig) {
				if (!SET_CONFIG) _parseConfig(outerConfig);
				ALLOWED_TAGS = outerTags;
				ALLOWED_ATTR = outerAttr;
				DOMPurify.removed = outerRemoved;
			}
		}
	};
	DOMPurify.setConfig = function() {
		let cfg = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
		_parseConfig(cfg);
		SET_CONFIG = true;
		SET_CONFIG_ALLOWED_TAGS = ALLOWED_TAGS;
		SET_CONFIG_ALLOWED_ATTR = ALLOWED_ATTR;
	};
	DOMPurify.clearConfig = function() {
		CONFIG = null;
		SET_CONFIG = false;
		SET_CONFIG_ALLOWED_TAGS = null;
		SET_CONFIG_ALLOWED_ATTR = null;
		trustedTypesPolicy = defaultTrustedTypesPolicy;
		emptyHTML = "";
	};
	DOMPurify.isValidAttribute = function(tag, attr, value) {
		if (!CONFIG) _parseConfig({});
		const lcTag = transformCaseFunc(tag);
		const lcName = transformCaseFunc(attr);
		if (typeof value === "string" && (_isUnsafeAttributeValue(attr, value) || !ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value))) return false;
		return _isValidAttribute(lcTag, lcName, value);
	};
	DOMPurify.addHook = function(entryPoint, hookFunction) {
		if (typeof hookFunction !== "function") return;
		if (!objectHasOwnProperty(hooks, entryPoint)) return;
		arrayPush(hooks[entryPoint], hookFunction);
	};
	DOMPurify.removeHook = function(entryPoint, hookFunction) {
		if (!objectHasOwnProperty(hooks, entryPoint)) return;
		if (hookFunction !== void 0) {
			const index = arrayLastIndexOf(hooks[entryPoint], hookFunction);
			return index === -1 ? void 0 : arraySplice(hooks[entryPoint], index, 1)[0];
		}
		return arrayPop(hooks[entryPoint]);
	};
	DOMPurify.removeHooks = function(entryPoint) {
		if (!objectHasOwnProperty(hooks, entryPoint)) return;
		hooks[entryPoint] = [];
	};
	DOMPurify.removeAllHooks = function() {
		hooks = _createHooksMap();
	};
	return DOMPurify;
}
var purify_default = createDOMPurify();


//# sourceMappingURL=purify.es.mjs.map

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
/*!*****************************!*\
  !*** ./src/pages/neovim.js ***!
  \*****************************/
__webpack_require__.r(__webpack_exports__);
/* harmony import */ var _content_scripts_common_runtime_js__WEBPACK_IMPORTED_MODULE_0__ = __webpack_require__(/*! ../content_scripts/common/runtime.js */ "./src/content_scripts/common/runtime.js");
/* harmony import */ var _content_scripts_common_utils_js__WEBPACK_IMPORTED_MODULE_1__ = __webpack_require__(/*! ../content_scripts/common/utils.js */ "./src/content_scripts/common/utils.js");


document.addEventListener("surfingkeys:defaultSettingsLoaded", function(evt) {
    const { normal, api } = evt.detail;

    const np  = new Promise((resolve, reject) => {
        import(/* webpackIgnore: true */ './neovim_lib.mjs').then((nvimlib) => {
            nvimlib.default().then(({nvim, destroy}) => {
                function rpc(data) {
                    const [ event, args ] = data;
                    if (event === "Enter") {
                        if (args.length) {
                            normal.feedkeys(args[0]);
                        } else {
                            document.body.classList.add("neovim-disabled");
                            normal.enter();
                        }
                    }
                }
                nvim.on('nvim:open', () => {
                    nvim.input('<Esc>');
                    nvim.on('surfingkeys:rpc', rpc);
                });
                nvim.on('nvim:close', () => {
                    window.close();
                });
                resolve(nvim);
            });
        });
    });
    np.then((nvim) => {
        (0,_content_scripts_common_runtime_js__WEBPACK_IMPORTED_MODULE_0__.RUNTIME)('connectNative', {mode: "standalone"}, (resp) => {
            if (resp.error) {
                (0,_content_scripts_common_utils_js__WEBPACK_IMPORTED_MODULE_1__.setSanitizedContent)(document.querySelector('#overlay'), resp.error);
                document.body.classList.add("neovim-disabled");
            } else {
                normal.exit();
                api.mapkey('<Alt-i>', '', function() {
                    document.body.classList.remove("neovim-disabled");
                    normal.exit();
                });
                api.map('i', '<Alt-i>');
                nvim.connect(resp.url);
            }
        });
    });
});

})();

/******/ })()
;
