// ==UserScript==
// @name         PTA 学习辅助｜题库 + AI 自动作答（V2.0.4）
// @namespace    https://github.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2
// @version      2.0.4
// @description  题库优先、未命中自动转 DeepSeek / 豆包 / Codex(OpenAI Responses) 等 API；支持自动填充、自动提交、后台确认后等待 1–2 秒并自动进入下一题。
// @author       Local
// @match        https://pintia.cn/*
// @match        https://www.pintia.cn/*
// @connect      tk.enncy.cn
// @connect      api.deepseek.com
// @connect      ark.cn-beijing.volces.com
// @connect      api.openai.com
// @connect      pintia.cn
// @connect      *
// @homepageURL  https://github.com/D89-sek/pta-yanxi-study-helper/tree/ai-auto-submit-v2
// @supportURL   https://github.com/D89-sek/pta-yanxi-study-helper/issues
// @downloadURL  https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js
// @updateURL    https://raw.githubusercontent.com/D89-sek/pta-yanxi-study-helper/ai-auto-submit-v2/variants/ai-auto-submit-v2/pta-yanxi-study-helper.user.js
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_setClipboard
// @run-at       document-start
// @noframes
// ==/UserScript==

(function () {
  "use strict";

  const STORAGE = {
    token: "pta_yanxi_study_helper_token_v1",
    position: "pta_yanxi_study_helper_position_v1",
    open: "pta_yanxi_study_helper_open_v1",
    autofill: "pta_yanxi_study_helper_autofill_v1",
    sound: "pta_yanxi_study_helper_sound_v1",
    aiProvider: "pta_yanxi_study_helper_ai_provider_v2",
    aiProfiles: "pta_yanxi_study_helper_ai_profiles_v2",
    aiFallback: "pta_yanxi_study_helper_ai_fallback_v2",
    autoSubmit: "pta_yanxi_study_helper_auto_submit_v2",
    autoNext: "pta_yanxi_study_helper_auto_next_v2",
  };

  const API_URL = "https://tk.enncy.cn/query";
  const MIN_WIDTH = 360;
  const EDGE_GAP = 8;
  const HEADER_HEIGHT = 48;
  const SUBMIT_LABELS = [
    "提交本题作答",
    "提交本题",
    "提交答案",
    "保存并提交",
    "提交",
    "submit for this problem",
    "submit answer",
    "submit",
  ];
  const AI_PROVIDERS = {
    deepseek: {
      label: "DeepSeek",
      protocol: "chat",
      endpoint: "https://api.deepseek.com/chat/completions",
      model: "deepseek-chat",
      requireKey: true,
    },
    doubao: {
      label: "豆包（火山方舟）",
      protocol: "chat",
      endpoint: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
      model: "",
      requireKey: true,
    },
    codex: {
      label: "Codex / OpenAI Responses",
      protocol: "responses",
      endpoint: "https://api.openai.com/v1/responses",
      model: "gpt-5-codex",
      requireKey: true,
    },
    "custom-chat": {
      label: "自定义 OpenAI 兼容接口（Chat）",
      protocol: "chat",
      endpoint: "",
      model: "",
      requireKey: false,
    },
    "custom-responses": {
      label: "自定义 Responses 接口",
      protocol: "responses",
      endpoint: "",
      model: "",
      requireKey: false,
    },
  };

  let lastAnswer = "";
  let lastLoadedUrl = "";
  let currentExtraction = null;
  let extractedQuestions = [];
  let activeQuestionId = "";
  let displayedResults = [];
  let busyMode = "";
  let batchCancelRequested = false;
  let activeBatchTotal = 0;
  let completionAudioContext = null;

  const questionDrafts = new Map();
  const selectedQuestionIds = new Set();
  const questionStates = new Map();

  const ptaNetworkEvents = [];
  let ptaNetworkSequence = 0;

  function resolveRequestUrl(rawUrl) {
    try {
      return new URL(String(rawUrl || ""), location.href).href;
    } catch {
      return String(rawUrl || "");
    }
  }

  function isPtaSubmissionRequest(method, url) {
    const verb = String(method || "GET").toUpperCase();
    if (!["POST", "PUT", "PATCH"].includes(verb)) return false;
    try {
      const pathname = new URL(resolveRequestUrl(url)).pathname;
      return (
        /^\/api\/(?:exams\/[^/]+\/)?exam-submissions\/?$/.test(pathname) ||
        /^\/api\/problem-sets\/[^/]+\/submissions\/?$/.test(pathname)
      );
    } catch {
      return false;
    }
  }

  function summarizePtaApiError(payload) {
    const error = payload?.error;
    const errorList = Array.isArray(payload?.errors)
      ? payload.errors
      : Array.isArray(error)
        ? error
        : [];
    const candidates = [
      typeof error === "string" ? error : error?.message,
      typeof payload?.message === "string" ? payload.message : "",
      typeof payload?.detail === "string" ? payload.detail : "",
      ...errorList.map((item) =>
        typeof item === "string" ? item : item?.message || item?.detail || ""
      ),
    ];
    const detail = candidates.find(
      (value) => typeof value === "string" && value.trim()
    );
    return detail ? detail.replace(/\s+/g, " ").trim().slice(0, 240) : "";
  }

  function assessPtaSubmissionResponse(status, rawText, transportError = "") {
    if (transportError) return { ok: false, error: transportError };
    if (status < 200 || status >= 300) {
      const raw = String(rawText || "").trim();
      let detail = "";
      try {
        detail = summarizePtaApiError(JSON.parse(raw));
      } catch {
        detail = "";
      }
      return {
        ok: false,
        error: `平台提交接口返回 HTTP ${status || "网络错误"}${detail ? `：${detail}` : ""}`,
      };
    }

    const raw = String(rawText || "").trim();
    if (!raw) return { ok: true };

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      if (/^<!doctype\s+html|^<html\b/i.test(raw)) {
        return {
          ok: false,
          error: "平台提交接口返回了 HTML 页面，可能登录已过期或请求被重定向",
        };
      }
      return {
        ok: false,
        error: "平台提交接口返回的内容不是有效 JSON",
      };
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: true };
    }

    const errorValue = parsed.error;
    const errorList = parsed.errors;
    const hasErrorValue =
      (typeof errorValue === "string" && Boolean(errorValue.trim())) ||
      (Array.isArray(errorValue) && errorValue.length > 0) ||
      (Boolean(errorValue) &&
        typeof errorValue === "object" &&
        Object.keys(errorValue).length > 0) ||
      (Array.isArray(errorList) && errorList.length > 0) ||
      (typeof errorList === "string" && Boolean(errorList.trim()));
    if (hasErrorValue || parsed.success === false || parsed.ok === false) {
      return {
        ok: false,
        error: `平台提交接口返回业务失败：${summarizePtaApiError(parsed) || "未提供错误详情"}`,
      };
    }
    return {
      ok: true,
      submissionId: String(
        parsed.submissionId ?? parsed.id ?? parsed.data?.submissionId ?? parsed.data?.id ?? ""
      ),
    };
  }

  function installPtaNetworkMonitor() {
    const pageWindow =
      typeof unsafeWindow !== "undefined" && unsafeWindow
        ? unsafeWindow
        : window;
    const recordRequest = (method, url) => ({
      id: ++ptaNetworkSequence,
      method: String(method || "GET").toUpperCase(),
      url: resolveRequestUrl(url),
      status: 0,
      startedAt: performance.now(),
      finishedAt: 0,
      done: false,
      ok: false,
    });

    const finishRecord = (record, status, rawText = "", transportError = "") => {
      if (record.done) return;
      record.done = true;
      record.status = Number(status || 0);
      record.finishedAt = performance.now();
      const assessment = assessPtaSubmissionResponse(
        record.status,
        rawText,
        transportError
      );
      record.ok = assessment.ok;
      record.error = assessment.error || "";
      record.submissionId = assessment.submissionId || "";
    };

    try {
      const NativeXHR = pageWindow.XMLHttpRequest;
      if (NativeXHR?.prototype?.open && NativeXHR.prototype.send) {
        const nativeOpen = NativeXHR.prototype.open;
        const nativeSend = NativeXHR.prototype.send;
        NativeXHR.prototype.open = function patchedOpen(method, url, ...rest) {
          this.__ptaHelperRequestMeta = {
            method: String(method || "GET").toUpperCase(),
            url: resolveRequestUrl(url),
          };
          return nativeOpen.call(this, method, url, ...rest);
        };
        NativeXHR.prototype.send = function patchedSend(...args) {
          const meta = this.__ptaHelperRequestMeta;
          if (meta && isPtaSubmissionRequest(meta.method, meta.url)) {
            const record = recordRequest(meta.method, meta.url);
            ptaNetworkEvents.push(record);
            if (ptaNetworkEvents.length > 80) ptaNetworkEvents.shift();
            this.addEventListener("loadend", () => {
              let rawText = "";
              try {
                if (!this.responseType || this.responseType === "text") {
                  rawText = this.responseText;
                } else if (this.responseType === "json" && this.response != null) {
                  rawText = JSON.stringify(this.response);
                }
              } catch {
                rawText = "";
              }
              finishRecord(
                record,
                this.status,
                rawText,
                this.status === 0 ? "平台提交请求失败或被取消" : ""
              );
            }, { once: true });
          }
          return nativeSend.apply(this, args);
        };
      }
    } catch {
      // 网络监听失败时仍可使用 DOM 结果作为后备确认。
    }

    try {
      const nativeFetch = pageWindow.fetch;
      const PageRequest = pageWindow.Request || Request;
      if (typeof nativeFetch === "function") {
        pageWindow.fetch = function patchedFetch(input, init) {
          const method =
            init?.method ||
            (input instanceof PageRequest ? input.method : "GET");
          const url =
            input instanceof PageRequest ? input.url : String(input || "");
          if (!isPtaSubmissionRequest(method, url)) {
            return nativeFetch.apply(this, arguments);
          }
          const record = recordRequest(method, url);
          ptaNetworkEvents.push(record);
          if (ptaNetworkEvents.length > 80) ptaNetworkEvents.shift();
          return nativeFetch.apply(this, arguments).then(
            (response) => {
              let textPromise;
              try {
                textPromise = response.clone().text();
              } catch {
                textPromise = Promise.resolve("");
              }
              textPromise.then(
                (rawText) => finishRecord(record, response.status, rawText),
                () => finishRecord(record, response.status, "")
              );
              return response;
            },
            (error) => {
              finishRecord(record, 0, "", "平台提交请求失败或被取消");
              throw error;
            }
          );
        };
      }
    } catch {
      // 页面若冻结了 fetch 引用，XHR 监听或 DOM 后备仍会生效。
    }

    return {
      snapshot() {
        return ptaNetworkSequence;
      },
      getSubmissionResultSince(sinceId) {
        const record = ptaNetworkEvents.find(
          (event) => event.id > sinceId && event.done
        );
        if (!record) return null;
        return record.ok
          ? {
              ok: true,
              status: record.status,
              url: record.url,
              submissionId: record.submissionId || "",
            }
          : {
              ok: false,
              status: record.status,
              error: record.error || "平台提交接口未返回成功结果",
            };
      },
      async waitForSubmissionAck(sinceId, timeout = 30000) {
        const deadline = performance.now() + timeout;
        while (performance.now() < deadline) {
          const result = this.getSubmissionResultSince(sinceId);
          if (result) return result;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        return {
          ok: false,
          status: 0,
          error: "未检测到 PTA 提交接口的成功响应",
        };
      },
    };
  }

  const ptaNetworkMonitor = installPtaNetworkMonitor();
  let allowConfirmedSubmitNavigation = false;

  function installPtaNavigationConfirmBridge() {
    const pageWindow =
      typeof unsafeWindow !== "undefined" && unsafeWindow
        ? unsafeWindow
        : window;
    if (pageWindow.__ptaHelperNavigationConfirmBridge) return;
    const nativeConfirm = pageWindow.confirm;
    if (typeof nativeConfirm !== "function") return;
    pageWindow.__ptaHelperNavigationConfirmBridge = true;
    pageWindow.confirm = function patchedConfirm(message) {
      if (
        allowConfirmedSubmitNavigation &&
        /有未被?提交的更改.{0,16}确认离开/i.test(String(message || ""))
      ) {
        return true;
      }
      return nativeConfirm.apply(this, arguments);
    };
  }

  installPtaNavigationConfirmBridge();

  function startHelperUi() {
  function isProblemPage() {
    return (
      /\/problem-sets\/[^/]+\/.+problems\//.test(location.pathname) ||
      new URLSearchParams(location.search).has("problemSetProblemId")
    );
  }

  function isVisible(element) {
    if (!(element instanceof Element)) return false;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.display !== "none" &&
      style.visibility !== "hidden"
    );
  }

  const PROBLEM_MARKERS = [
    "输入格式",
    "输出格式",
    "输入样例",
    "输出样例",
    "样例输入",
    "样例输出",
    "裁判测试程序样例",
    "函数接口定义",
    "题目描述",
    "编程要求",
    "数据范围",
  ];

  function markerCount(text) {
    return PROBLEM_MARKERS.reduce(
      (count, marker) => count + (text.includes(marker) ? 1 : 0),
      0
    );
  }

  function pageProblemType() {
    const match = location.pathname.match(/\/problems\/type\/(\d+)/i);
    const typeId = match?.[1] || "";
    if (typeId === "1") return "judgement";
    if (typeId === "2") return "single";
    if (typeId === "3") return "multiple";
    if (typeId === "7") return "programming";
    if (typeId === "10") return "function";
    return "unknown";
  }

  function isOwnPanelNode(element) {
    return Boolean(element?.closest?.("#pta-yanxi-study-helper-host"));
  }

  // CodeMirror 6 的可编辑层是 .cm-content；题目样例里的同名节点是只读的。
  // 只把当前可编辑的代码层当作答题区，避免把样例代码误判成答案。
  function isCodeEditorSurface(element) {
    if (!(element instanceof Element)) return false;
    if (element.getAttribute("contenteditable") !== "true") return false;
    return Boolean(
      element.classList.contains("cm-content") ||
        element.classList.contains("CodeMirror-code") ||
        element.closest(".cm-editor,.CodeMirror,.monaco-editor")
    );
  }

  function getEditableCodeSurfaces(scope = document) {
    if (!scope || typeof scope.querySelectorAll !== "function") return [];
    return Array.from(scope.querySelectorAll('[contenteditable="true"]')).filter(
      (element) =>
        isCodeEditorSurface(element) &&
        isVisible(element) &&
        element.getAttribute("aria-readonly") !== "true" &&
        !element.closest(".cm-tooltip,.cm-panels,.monaco-editor .suggest-widget") &&
        !isOwnPanelNode(element)
    );
  }

  function containsEditableCodeSurface(node) {
    return getEditableCodeSurfaces(node).length > 0;
  }

  function containsSeparatedAnswerSurface(node, anchor) {
    return getEditableCodeSurfaces(node).some((editor) =>
      horizontallyBeside(anchor, editor)
    );
  }

  // 编程题/函数题：从“输入格式”“输入样例”等标题向上寻找最小的题目容器。
  // 不依赖 PTA 的样式类名，兼容公开题页和主浏览器里的“答题中”详情页。
  function addUniqueRoot(roots, root) {
    if (!root) return;
    if (roots.some((item) => item === root)) return;

    // 同一道题可能有多个章节标题。若当前节点已经包含一个更小的题目容器，
    // 它通常只是整页或外层容器，应跳过，避免把多道题合并成一道。
    if (roots.some((item) => root !== item && root.contains(item))) return;

    const childIndex = roots.findIndex(
      (item) => item !== root && item.contains(root)
    );
    if (childIndex >= 0) roots[childIndex] = root;
    else roots.push(root);
  }

  function documentOrderSort(nodes) {
    return nodes.sort((a, b) => {
      if (a === b) return 0;
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1;
    });
  }

  function markedProblemRootFromAnchor(anchor) {
    let node = anchor.parentElement;
    let safeRoot = null;
    for (let depth = 0; node && depth < 11; depth += 1, node = node.parentElement) {
      // 左右分栏时，答案编辑器在题目右侧。一旦爬到同时包含编辑器和
      // 题干的共同祖先就必须停止，不能把整张答题页当成题目。
      if (containsSeparatedAnswerSurface(node, anchor)) break;
      if (node.tagName === "BODY" || node.tagName === "HTML" || node.id === "exam-app") {
        break;
      }
      const text = node.innerText || "";
      if (text.length > 60000) break;
      if (text.length <= 40) continue;
      const hasLimits =
        text.includes("分数") ||
        text.includes("代码长度限制") ||
        text.includes("时间限制") ||
        text.includes("函数接口定义") ||
        text.includes("裁判测试程序样例");
      if (markerCount(text) < 2) continue;
      if (hasLimits) return node;
      // 资源限制有时在左栏外层底栏。记住不越过编辑器的最大安全容器，
      // 找不到限制信息时仍只返回左侧题目区域。
      if (node.tagName !== "MAIN") safeRoot = node;
    }
    return safeRoot;
  }

  function findMarkedProblemRoots() {
    const headingText =
      /^(?:输入格式|输出格式|输入样例|输出样例|样例输入|样例输出|裁判测试程序样例|函数接口定义|题目描述|编程要求|数据范围)[：:]?$/;
    const anchors = Array.from(
      document.querySelectorAll("h1,h2,h3,h4,h5,h6,p,strong,span,div")
    ).filter((node) => {
      if (!isVisible(node)) return false;
      if (node.children.length > 0) return false;
      return headingText.test((node.textContent || "").trim());
    });

    const roots = [];
    for (const anchor of anchors) {
      addUniqueRoot(roots, markedProblemRootFromAnchor(anchor));
    }
    return documentOrderSort(roots);
  }

  function findLegacyProblemRoots() {
    const preferred = Array.from(
      document.querySelectorAll(
        "span.text-darkest.font-bold.text-lg,.text-darkest.font-bold.text-lg"
      )
    ).filter(isVisible);
    const scoredTitles = preferred.filter((node) =>
      /分数\s*\d/.test(node.parentElement?.innerText || "")
    );
    const titleNodes = scoredTitles.length ? scoredTitles : preferred.slice(0, 1);
    const roots = [];

    for (const titleNode of titleNodes) {
      let node = titleNode;
      for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
        if (containsSeparatedAnswerSurface(node, titleNode)) break;
        if (node.tagName === "BODY" || node.tagName === "HTML" || node.id === "exam-app") {
          break;
        }
        const text = node.innerText || "";
        if (text.length > 60000) break;
        if (markerCount(text) >= 1 && text.length > 80) {
          addUniqueRoot(roots, node);
          break;
        }
      }
    }
    return documentOrderSort(roots);
  }

  function findSemanticProblemRoots() {
    const roots = [];
    const markdownBlocks = Array.from(
      document.querySelectorAll(".rendered-markdown")
    ).filter((node) => isVisible(node) && !isOwnPanelNode(node));

    for (const block of markdownBlocks) {
      if (containsEditableCodeSurface(block)) continue;
      let text = block.innerText || "";
      if (text.length < 80 || markerCount(text) < 1) continue;

      let candidate = block;
      let node = block.parentElement;
      for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
        if (
          !isVisible(node) ||
          node.tagName === "MAIN" ||
          node.tagName === "BODY" ||
          node.tagName === "HTML" ||
          node.id === "exam-app" ||
          containsSeparatedAnswerSurface(node, block)
        ) {
          break;
        }
        const parentText = node.innerText || "";
        if (parentText.length > 60000) break;
        candidate = node;
        if (
          parentText.includes("代码长度限制") ||
          parentText.includes("时间限制") ||
          parentText.includes("分数")
        ) {
          break;
        }
      }
      addUniqueRoot(roots, candidate);
    }
    return documentOrderSort(roots);
  }

  function findWrittenProblemRoots() {
    const markedRoots = findMarkedProblemRoots();
    if (markedRoots.length) return markedRoots;
    const legacyRoots = findLegacyProblemRoots();
    return legacyRoots.length ? legacyRoots : findSemanticProblemRoots();
  }

  function visibleTextFromNode(root) {
    const BLOCK_TAGS = new Set([
      "DIV",
      "P",
      "SECTION",
      "ARTICLE",
      "H1",
      "H2",
      "H3",
      "H4",
      "H5",
      "H6",
      "LI",
      "TR",
      "PRE",
      "TABLE",
      "UL",
      "OL",
      "LABEL",
      "DT",
      "DD",
    ]);
    const SKIP_SELECTOR =
      "script,style,noscript,svg,button,input,textarea,select,.cm-gutters,.cm-layer,.cm-panels,.cm-tooltip,.monaco-editor,[aria-hidden='true']";

    function walk(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.nodeValue.replace(/\u00a0/g, " ");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";

      const element = node;

      // PTA 用 CodeMirror 展示代码。只取实际代码行，避免把行号栏也提取进去。
      if (element.classList.contains("cm-content")) {
        // 可编辑的 CodeMirror 是答题编辑器，不是题干，绝不读取其中内容。
        if (element.getAttribute("contenteditable") === "true") return "";
        const code = Array.from(element.querySelectorAll(".cm-line"))
          .map((line) => line.textContent)
          .join("\n");
        return `\n${code}\n`;
      }

      // KaTeX 同时包含 MathML 和视觉排版两套文本，直接读取会重复公式。
      // 优先使用其中保存的 TeX 原文，可避免出现 "mm"、"m<nm<n" 这样的重复。
      if (element.classList.contains("katex")) {
        const annotation = element.querySelector("annotation");
        if (annotation?.textContent) return annotation.textContent;
        const visibleMath = element.querySelector(".katex-html");
        return visibleMath ? visibleMath.textContent : element.textContent || "";
      }

      if (element.matches(SKIP_SELECTOR)) return "";
      if (element.tagName === "BR") return "\n";
      if (element.tagName === "IMG") {
        const description =
          element.getAttribute("alt") ||
          element.getAttribute("aria-label") ||
          "图片";
        return ` [图片：${description}] `;
      }

      let result = "";
      for (const child of element.childNodes) result += walk(child);
      return BLOCK_TAGS.has(element.tagName) ? `\n${result}\n` : result;
    }

    return walk(root);
  }

  function cleanExtractedText(raw, title = "") {
    const ignoredLine =
      /^(?:\d+-\d+|分数\s*\d+(?:\.\d+)?|全屏浏览|切换布局|复制内容|格式|全屏|收起|展开|展开全部|作者\s*.*|单位\s*.*|无提交记录|无答题权限|登录|上一题|下一题|题目描述|Toggle Sidebar|保存|提交本题作答|测试用例|提前结束答题|答题中)$/;
    const output = [];
    let previousWasBlank = false;
    let titleSeen = false;

    for (const originalLine of raw.split(/\r?\n/)) {
      const line = originalLine
        .replace(/\u200b/g, "")
        .replace(/[ \t]+$/g, "");
      let trimmed = line.trim();
      let cleanedLine = line;

      if (ignoredLine.test(trimmed)) continue;

      // PTA 答题页有些元信息使用相邻的 inline span，innerText 会拼成
      // “分数 2作者 某老师单位 某大学”。在保留代码缩进的前提下拆掉前缀。
      if (/^分数\s*\d/.test(trimmed)) {
        trimmed = trimmed.replace(/^分数\s*\d+(?:\.\d+)?\s*/, "");
        trimmed = trimmed.replace(/^作者\s+.*?(?=单位\s|$)/, "");
        trimmed = trimmed.replace(/^单位\s+.*$/, "");
        if (!trimmed) continue;
        cleanedLine = trimmed;
      }
      if (title && trimmed === title) {
        if (titleSeen) continue;
        titleSeen = true;
      }

      if (!trimmed) {
        if (!previousWasBlank && output.length) output.push("");
        previousWasBlank = true;
        continue;
      }

      output.push(cleanedLine);
      previousWasBlank = false;
    }

    return output.join("\n").trim();
  }

  const OPTION_INPUT_SELECTOR =
    'input[id^="input-radio-option-"],input[id^="input-checkbox-option-"]';

  function optionInputInfo(input) {
    const match = /^input-(radio|checkbox)-option-(.+)-([A-Za-z0-9]+)$/.exec(
      input.id || ""
    );
    if (!match) return null;
    return { kind: match[1], questionId: match[2], optionKey: match[3] };
  }

  function findQuestionCard(input, questionId, kind) {
    let node = input.parentElement;
    let fallback = null;
    const groupKey = `${kind}:${questionId}`;

    for (let depth = 0; node && depth < 14; depth += 1, node = node.parentElement) {
      if (node.id === questionId) return node;
      if (node === document.body) break;

      const optionInputs = Array.from(
        node.querySelectorAll(OPTION_INPUT_SELECTOR)
      );
      if (!optionInputs.length) continue;

      const infos = optionInputs
        .map(optionInputInfo)
        .filter(Boolean);
      const containsOtherGroup = infos.some(
        (info) => `${info.kind}:${info.questionId}` !== groupKey
      );
      if (containsOtherGroup) break;

      // 在尚未遇到题号按钮时，保留“最大的单题容器”，而不是停在选项列表上。
      fallback = node;
      if (infos.some((info) => `${info.kind}:${info.questionId}` === groupKey)) {
        fallback = node;
        const hasQuestionNumber = Array.from(node.querySelectorAll("button")).some(
          (button) => /^\d+-\d+$/.test((button.innerText || "").trim())
        );
        if (hasQuestionNumber) return node;
      }
    }
    return fallback;
  }

  function collectExamQuestionGroups() {
    const grouped = new Map();
    const inputs = document.querySelectorAll(OPTION_INPUT_SELECTOR);

    for (const input of inputs) {
      const info = optionInputInfo(input);
      if (!info) continue;
      const key = `${info.kind}:${info.questionId}`;
      if (!grouped.has(key)) {
        grouped.set(key, {
          key,
          questionId: info.questionId,
          kind: info.kind,
          inputs: [],
          card: null,
          number: "",
        });
      }
      grouped.get(key).inputs.push(input);
    }

    const result = [];
    for (const group of grouped.values()) {
      const card = findQuestionCard(
        group.inputs[0],
        group.questionId,
        group.kind
      );
      if (!card || !isVisible(card) || card.closest("[aria-hidden='true']")) continue;
      group.card = card;
      const numberButton = Array.from(card.querySelectorAll("button")).find(
        (button) => /^\d+-\d+$/.test((button.innerText || "").trim())
      );
      group.number = numberButton?.innerText.trim() || "";
      result.push(group);
    }
    return result;
  }

  function bestVisibleQuestion(questions) {
    const middle = window.innerHeight / 2;
    const visible = questions
      .filter((question) => question.element)
      .map((question) => ({
        question,
        rect: question.element.getBoundingClientRect(),
      }))
      .filter(({ rect }) => rect.bottom > 40 && rect.top < window.innerHeight - 40)
      .sort((a, b) => {
        const distanceA = Math.abs((a.rect.top + a.rect.bottom) / 2 - middle);
        const distanceB = Math.abs((b.rect.top + b.rect.bottom) / 2 - middle);
        return distanceA - distanceB;
      });
    return (visible[0] || { question: questions[0] }).question;
  }

  function splitChoiceText(text) {
    const lines = text.split("\n");
    const firstOption = lines.findIndex((line) =>
      /^[A-ZＡ-Ｚ][.．、]\s*/.test(line.trim())
    );
    if (firstOption <= 0) {
      return { stem: text.trim(), optionsText: "" };
    }
    return {
      stem: lines.slice(0, firstOption).join("\n").trim(),
      optionsText: lines
        .slice(firstOption)
        .map((line) => line.trim())
        .filter(Boolean)
        .join("\n"),
    };
  }

  function shortenText(text, limit) {
    const compact = String(text || "").replace(/\s+/g, " ").trim();
    return compact.length > limit ? `${compact.slice(0, limit)}…` : compact;
  }

  function buildExamQuestions(groups) {
    const questions = [];
    for (const [index, group] of groups.entries()) {
      const text = cleanExtractedText(visibleTextFromNode(group.card));
      if (!text) continue;
      const { stem, optionsText } = splitChoiceText(text);
      const type =
        group.kind === "checkbox"
          ? "multiple"
          : pageProblemType() === "judgement"
            ? "judgement"
            : "single";
      const number = group.number || `第 ${index + 1} 题`;
      const summary = shortenText(stem, 46) || "题目";
      questions.push({
        id: `choice:${group.key}`,
        number,
        summary,
        title: `${number} ${summary}`,
        text,
        stem,
        optionsText,
        type,
        kind: "choice",
        sourceKind: group.kind,
        sourceQuestionId: group.questionId,
        element: group.card,
      });
    }
    return questions;
  }

  function textHash(text) {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function buildWrittenQuestions(roots) {
    const questions = [];

    for (const root of roots) {
      const text = cleanExtractedText(visibleTextFromNode(root));
      const textKey = text.replace(/\s+/g, " ").trim();
      if (!text) continue;

      const firstLine =
        text.split("\n").find((line) => line.trim())?.trim() || "题目";
      const number = `第 ${questions.length + 1} 题`;
      const summary = shortenText(firstLine, 46);
      questions.push({
        id: `written:${questions.length + 1}:${textHash(textKey)}`,
        number,
        summary,
        title: `${number} ${summary}`,
        text,
        stem: text,
        optionsText: "",
        type: pageProblemType(),
        kind: "written",
        element: root,
      });
    }
    return questions;
  }

  function extractProblems() {
    const groups = collectExamQuestionGroups();
    if (groups.length) return buildExamQuestions(groups);
    return buildWrittenQuestions(findWrittenProblemRoots());
  }

  function extractProblem(preferredQuestionId = "") {
    const questions = extractProblems();
    return (
      questions.find((question) => question.id === preferredQuestionId) ||
      bestVisibleQuestion(questions) ||
      null
    );
  }

  function request(options) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: options.method || "GET",
        url: options.url,
        headers: options.headers,
        data: options.data,
        timeout: options.timeout || 120000,
        onload: resolve,
        onerror: () => reject(new Error("网络请求失败")),
        ontimeout: () => reject(new Error("请求超时")),
        onabort: () => reject(new Error("请求已取消")),
      });
    });
  }

  const host = document.createElement("div");
  host.id = "pta-yanxi-study-helper-host";
  host.style.cssText =
    "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;";

  // 使用 closed shadow root，避免 PTA 页面代码直接访问面板内容或已输入的 Token。
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; }
      button, input, textarea, select { font: inherit; }
      [hidden] { display: none !important; }

      .launcher {
        position: fixed;
        right: 22px;
        bottom: 22px;
        pointer-events: auto;
        border: 1px solid rgba(255,255,255,.35);
        border-radius: 999px;
        padding: 10px 16px;
        color: #fff;
        background: linear-gradient(135deg, #2563eb, #0f766e);
        box-shadow: 0 8px 24px rgba(15, 23, 42, .25);
        cursor: pointer;
        font: 600 14px/1.2 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
        letter-spacing: .02em;
      }
      .launcher:hover { filter: brightness(1.06); }
      .launcher:focus-visible,
      button:focus-visible,
      input:focus-visible,
      textarea:focus-visible,
      select:focus-visible,
      summary:focus-visible {
        outline: 2px solid #2563eb;
        outline-offset: 2px;
      }

      .panel {
        position: fixed;
        display: flex;
        flex-direction: column;
        width: 456px;
        min-width: 360px;
        max-width: calc(100vw - 16px);
        max-height: calc(100vh - 16px);
        overflow: hidden;
        resize: both;
        pointer-events: auto;
        color: #1f2937;
        background: #fff;
        border: 1px solid #d7e0ec;
        border-radius: 14px;
        box-shadow: 0 22px 64px rgba(15, 23, 42, .26), 0 4px 14px rgba(15, 23, 42, .12);
        font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif;
      }
      .panel.collapsed { min-height: 0; height: auto !important; resize: none; }
      .panel.collapsed .panel-body { display: none; }

      .panel-header {
        flex: 0 0 auto;
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 48px;
        padding: 10px 10px 10px 15px;
        color: #f8fafc;
        background: linear-gradient(120deg, #172554, #164e63);
        cursor: grab;
        touch-action: none;
        user-select: none;
      }
      .panel-header.dragging { cursor: grabbing; }
      .panel-title { flex: 1; min-width: 0; }
      .panel-title strong {
        display: block;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 14px;
        font-weight: 700;
      }
      .panel-title small {
        display: block;
        margin-top: 1px;
        color: #bae6fd;
        font-size: 11px;
        font-weight: 400;
      }
      .header-actions { display: flex; gap: 4px; }
      .icon-button {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        padding: 0;
        color: #e0f2fe;
        background: rgba(255,255,255,.1);
        border: 1px solid rgba(255,255,255,.14);
        border-radius: 8px;
        cursor: pointer;
        font-size: 17px;
        line-height: 1;
      }
      .icon-button:hover { background: rgba(255,255,255,.2); }

      .panel-body {
        display: flex;
        flex-direction: column;
        gap: 9px;
        min-height: 0;
        padding: 14px 15px 16px;
        overflow: auto;
        background: #f8fafc;
      }
      .field-label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        color: #334155;
        font-size: 12px;
        font-weight: 700;
      }
      .field-label .subtle { color: #64748b; font-weight: 400; }
      .row { display: flex; align-items: center; gap: 7px; min-width: 0; }
      .grow { flex: 1; min-width: 0; }
      .question-section {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .question-list {
        overflow: auto;
        max-height: 178px;
        background: #fff;
        border: 1px solid #d7e0ec;
        border-radius: 9px;
      }
      .question-item {
        display: flex;
        align-items: center;
        gap: 7px;
        min-height: 36px;
        padding: 4px 7px;
        border-bottom: 1px solid #edf1f6;
      }
      .question-item:last-child { border-bottom: 0; }
      .question-item.active {
        background: #eff6ff;
        box-shadow: inset 3px 0 0 #2563eb;
      }
      .question-check {
        flex: 0 0 auto;
        width: 15px;
        height: 15px;
        margin: 0;
        accent-color: #2563eb;
      }
      .question-open {
        display: flex;
        flex: 1;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 3px 0;
        color: #1e293b;
        text-align: left;
        background: transparent;
        border: 0;
        cursor: pointer;
      }
      .question-open:hover .question-title { color: #1d4ed8; }
      .question-number {
        flex: 0 0 auto;
        padding: 1px 5px;
        color: #1e40af;
        background: #dbeafe;
        border-radius: 5px;
        font-size: 10px;
        font-weight: 700;
      }
      .question-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-size: 12px;
      }
      .question-state {
        flex: 0 0 auto;
        color: #64748b;
        font-size: 10px;
        white-space: nowrap;
      }
      .question-state.loading { color: #1d4ed8; font-weight: 600; }
      .question-state.ok { color: #15803d; font-weight: 600; }
      .question-state.warn { color: #b45309; font-weight: 600; }
      .question-state.error { color: #b91c1c; font-weight: 600; }
      .question-tools { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
      .question-tools .small-button {
        height: 25px;
        padding: 0 7px;
        font-size: 10.5px;
      }

      input[type="password"], input[type="text"], select, textarea {
        width: 100%;
        color: #0f172a;
        background: #fff;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        box-shadow: inset 0 1px 2px rgba(15, 23, 42, .03);
      }
      input[type="password"], input[type="text"], select {
        height: 36px;
        padding: 0 10px;
        font-size: 13px;
      }
      select { padding-right: 26px; }
      textarea {
        display: block;
        flex: 1 1 190px;
        min-height: 150px;
        padding: 10px 11px;
        resize: vertical;
        font: 12.5px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, "Microsoft YaHei", monospace;
        white-space: pre-wrap;
      }
      input::placeholder, textarea::placeholder { color: #94a3b8; }

      .small-button, .action-button {
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        color: #334155;
        background: #fff;
        cursor: pointer;
        white-space: nowrap;
      }
      .small-button { height: 36px; padding: 0 10px; font-size: 12px; }
      .small-button:hover, .action-button:hover:not(:disabled) { background: #f1f5f9; }
      .action-button { min-height: 36px; padding: 6px 11px; font-size: 12.5px; font-weight: 600; }
      .action-button.primary {
        color: #fff;
        background: #2563eb;
        border-color: #2563eb;
      }
      .action-button.primary:hover:not(:disabled) { background: #1d4ed8; }
      .action-button.accent {
        color: #fff;
        background: #0f766e;
        border-color: #0f766e;
      }
      .action-button.accent:hover:not(:disabled) { background: #115e59; }
      .action-button.auto {
        color: #fff;
        background: #7c3aed;
        border-color: #7c3aed;
      }
      .action-button.auto:hover:not(:disabled) { background: #6d28d9; }
      button:disabled { cursor: not-allowed; opacity: .5; }
      .actions { display: flex; flex-wrap: wrap; gap: 7px; }
      .actions .primary { flex: 1; min-width: 130px; }
      .actions .accent { flex: 1; min-width: 148px; }
      .actions .auto { flex: 1 1 100%; }

      .settings-card {
        flex: 0 0 auto;
        color: #334155;
        background: #fff;
        border: 1px solid #d7e0ec;
        border-radius: 10px;
        overflow: hidden;
      }
      .settings-card > summary {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 9px 10px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 700;
        list-style: none;
        user-select: none;
      }
      .settings-card > summary::-webkit-details-marker { display: none; }
      .settings-card > summary::after {
        content: "+";
        color: #64748b;
        font-size: 15px;
        font-weight: 500;
      }
      .settings-card[open] > summary::after { content: "−"; }
      .settings-card[open] > summary {
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .settings-card .summary-note {
        margin-left: auto;
        color: #64748b;
        font-size: 10.5px;
        font-weight: 400;
      }
      .settings-body {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px;
      }
      .settings-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 7px;
      }
      .field-stack {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
      }
      .field-stack > span {
        color: #64748b;
        font-size: 10.5px;
      }
      .field-stack.full { grid-column: 1 / -1; }
      .automation-row {
        flex: 0 0 auto;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 7px;
        padding: 9px;
        color: #334155;
        background: #fff7ed;
        border: 1px solid #fed7aa;
        border-radius: 8px;
        font-size: 11.5px;
      }
      .automation-row label {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        cursor: pointer;
      }
      .automation-row input {
        flex: 0 0 auto;
        width: 15px;
        height: 15px;
        margin: 0;
        accent-color: #c2410c;
      }
      .automation-note {
        grid-column: 1 / -1;
        color: #9a3412;
        font-size: 10.5px;
        line-height: 1.45;
      }
      .autofill-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 9px;
        color: #334155;
        background: #f0fdfa;
        border: 1px solid #99f6e4;
        border-radius: 8px;
        font-size: 11.5px;
      }
      .sound-row {
        background: #f5f3ff;
        border-color: #ddd6fe;
      }
      .autofill-check {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        cursor: pointer;
      }
      .autofill-check input {
        flex: 0 0 auto;
        width: 15px;
        height: 15px;
        margin: 0;
        accent-color: #0f766e;
      }
      .hint { margin: -3px 0 0; color: #64748b; font-size: 11px; line-height: 1.5; }
      .meta { flex: 0 0 auto; color: #64748b; font-size: 11px; white-space: nowrap; }
      .meta.warn { color: #b45309; font-weight: 600; }

      .status {
        min-height: 20px;
        padding: 7px 9px;
        color: #475569;
        background: #eef2f7;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.45;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .status.ok { color: #166534; background: #f0fdf4; border-color: #bbf7d0; }
      .status.error { color: #b91c1c; background: #fef2f2; border-color: #fecaca; }
      .status.loading { color: #1d4ed8; background: #eff6ff; border-color: #bfdbfe; }

      .answer-card {
        border: 1px solid #dbe4f0;
        border-radius: 10px;
        background: #fff;
        overflow: hidden;
      }
      .answer-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 10px;
        color: #334155;
        background: #f1f5f9;
        border-bottom: 1px solid #e2e8f0;
        font-size: 12px;
        font-weight: 700;
      }
      .answer-kind { color: #64748b; font-size: 11px; font-weight: 400; }
      .answer-summary {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        padding: 7px 9px;
        background: #f8fafc;
        border-bottom: 1px solid #dbe4f0;
      }
      .summary-chip {
        padding: 2px 7px;
        color: #475569;
        background: #e8eef6;
        border-radius: 999px;
        font-size: 10.5px;
        line-height: 1.45;
        white-space: nowrap;
      }
      .summary-chip.ok { color: #166534; background: #dcfce7; }
      .summary-chip.fill { color: #115e59; background: #ccfbf1; }
      .summary-chip.warn { color: #92400e; background: #fef3c7; }
      .summary-chip.error { color: #991b1b; background: #fee2e2; }
      .summary-chip.pending { color: #1e40af; background: #dbeafe; }
      .answer-list { max-height: 360px; overflow: auto; }
      .answer-item + .answer-item { border-top: 1px solid #dbe4f0; }
      .answer-item.warn { background: #fffdf5; }
      .answer-item.failed { background: #fffafa; }
      .answer-item-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 10px;
        color: #475569;
        background: #f8fafc;
        border-bottom: 1px solid #edf1f6;
        font-size: 11px;
      }
      .answer-item-title {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        font-weight: 700;
      }
      .answer-item-tag { flex: 0 0 auto; color: #64748b; }
      .answer-item.failed .answer-item-tag { color: #b91c1c; }
      .answer-item.warn .answer-item-tag { color: #b45309; }
      .answer-item-tag.fill-ok { color: #15803d; font-weight: 600; }
      .answer-item-tag.fill-warn { color: #b45309; font-weight: 600; }
      .answer-text {
        margin: 0;
        padding: 11px 12px;
        overflow: auto;
        color: #111827;
        font: 13px/1.65 ui-monospace, SFMono-Regular, Menlo, Consolas, "Microsoft YaHei", monospace;
        white-space: pre-wrap;
        word-break: break-word;
        user-select: text;
      }
      .footer-note {
        color: #64748b;
        font-size: 11px;
        line-height: 1.45;
      }
      @media (max-width: 520px) {
        .panel { width: calc(100vw - 16px) !important; min-width: 0; }
        .launcher { right: 12px; bottom: 12px; }
      }
    </style>

    <button class="launcher" id="launcher" type="button" aria-expanded="false">
      题库参考
    </button>

    <section class="panel" id="panel" aria-label="PTA 学习参考面板" hidden>
      <header class="panel-header" id="drag-handle" title="按住拖动；双击回到右下角">
        <div class="panel-title">
          <strong>PTA 学习参考</strong>
          <small>题库优先 · AI 回退 · 可选自动提交与下一题</small>
        </div>
        <div class="header-actions">
          <button class="icon-button" id="collapse" type="button" aria-label="折叠面板" aria-expanded="true">−</button>
          <button class="icon-button" id="close" type="button" aria-label="关闭面板">×</button>
        </div>
      </header>

      <div class="panel-body">
        <div class="field-label">
          <span>言溪题库 Token</span>
          <span class="subtle">仅保存在本机脚本存储</span>
        </div>
        <div class="row">
          <input class="grow" id="token" type="password" autocomplete="off" spellcheck="false"
                 placeholder="粘贴个人中心“更多配置”里的 Token">
          <button class="small-button" id="toggle-token" type="button">显示</button>
          <button class="small-button" id="forget-token" type="button">清除</button>
        </div>
        <p class="hint">题库存到答案时返回题库匹配结果；查不到时可直接调用下方配置的 AI 接口，不依赖题库个人中心的 AI 开关。</p>

        <details class="settings-card" id="ai-settings" open>
          <summary>
            <span>AI 回退接口</span>
            <span class="summary-note">仅本机保存 Key</span>
          </summary>
          <div class="settings-body">
            <label class="field-stack full">
              <span>服务商 / 协议</span>
              <select id="ai-provider">
                <option value="deepseek">DeepSeek（Chat Completions）</option>
                <option value="doubao">豆包（火山方舟 Chat Completions）</option>
                <option value="codex">Codex / OpenAI（Responses API）</option>
                <option value="custom-chat">自定义 OpenAI 兼容接口（Chat）</option>
                <option value="custom-responses">自定义 Responses 接口</option>
              </select>
            </label>
            <label class="field-stack full">
              <span>API 地址（完整接口 URL）</span>
              <input id="ai-endpoint" type="text" autocomplete="off" spellcheck="false"
                     placeholder="https://.../v1/chat/completions">
            </label>
            <div class="settings-grid">
              <label class="field-stack">
                <span>模型</span>
                <input id="ai-model" type="text" autocomplete="off" spellcheck="false"
                       placeholder="模型名或豆包推理接入点 ID">
              </label>
              <label class="field-stack">
                <span>API Key</span>
                <div class="row">
                  <input class="grow" id="ai-key" type="password" autocomplete="off" spellcheck="false"
                         placeholder="sk-...">
                  <button class="small-button" id="toggle-ai-key" type="button">显示</button>
                </div>
              </label>
            </div>
            <div class="row">
              <label class="autofill-check grow">
                <input id="ai-fallback" type="checkbox" checked>
                <span>题库未返回可用答案时自动转 AI</span>
              </label>
              <button class="small-button" id="test-ai" type="button">测试接口</button>
            </div>
            <p class="hint">DeepSeek、豆包使用 Chat Completions；Codex 使用 OpenAI Responses API。自定义接口可填本地代理；模型名和完整 URL 均可在面板中修改。</p>
          </div>
        </details>

        <div class="question-section" id="question-section" hidden>
          <div class="row">
            <div class="field-label grow">
              <span>页面题目</span>
              <span class="subtle" id="question-summary"></span>
            </div>
            <div class="question-tools">
              <button class="small-button" id="select-all" type="button">全选</button>
              <button class="small-button" id="select-none" type="button">全不选</button>
              <button class="small-button" id="select-tail" type="button" title="只勾选当前题目及其后的题目">从此题到末尾</button>
            </div>
          </div>
          <div class="question-list" id="question-list" aria-label="已读取的题目列表"></div>
        </div>

        <div class="row">
          <div class="field-label grow">
            <span id="current-label">当前题目</span>
            <span class="subtle">发送前可修改</span>
          </div>
          <span class="meta" id="char-count">0 字</span>
          <button class="small-button" id="reload" type="button">重新读取</button>
        </div>
        <textarea id="question" spellcheck="false"
                  placeholder="打开 PTA 题目页后，点击“重新读取”。也可以在这里粘贴或修改题目。"></textarea>

        <div class="actions">
          <button class="action-button primary" id="ask" type="button">查询当前题</button>
          <button class="action-button accent" id="ask-all" type="button" hidden>批量查询已选</button>
          <button class="action-button" id="copy" type="button" disabled>复制参考内容</button>
          <button class="action-button" id="clear" type="button">清空</button>
          <button class="action-button auto" id="auto-run" type="button" disabled>自动答题（当前到末尾）</button>
        </div>

        <div class="autofill-row">
          <label class="autofill-check">
            <input id="autofill" type="checkbox" checked>
            <span>查询成功后自动填充到页面</span>
          </label>
          <button class="small-button" id="fill-page" type="button" disabled>填充当前题</button>
        </div>

        <div class="automation-row">
          <label>
            <input id="auto-submit" type="checkbox">
            <span>自动提交</span>
          </label>
          <label>
            <input id="auto-next" type="checkbox">
            <span>提交后自动下一题</span>
          </label>
          <div class="automation-note">两项均默认关闭。开启后，脚本先填充，再点击提交；只有检测到 PTA 提交接口成功响应，并随机等待 1–2 秒后才切换下一题。后台未确认时会停在本页。</div>
        </div>

        <div class="autofill-row sound-row">
          <label class="autofill-check">
            <input id="completion-sound" type="checkbox" checked>
            <span>查询结束后播放“叮叮”提示音</span>
          </label>
          <button class="small-button" id="test-sound" type="button">试听</button>
        </div>

        <div class="status" id="status" role="status" aria-live="polite">准备就绪。请先确认题目、题库 Token 或 AI 接口配置。</div>

        <div class="answer-card" id="answer-card" hidden>
          <div class="answer-head">
            <span id="answer-heading">参考内容</span>
            <span class="answer-kind" id="answer-kind"></span>
          </div>
          <div class="answer-summary" id="answer-summary" hidden></div>
          <div class="answer-list" id="answer-list"></div>
        </div>
        <div class="footer-note">参考/AI 内容可能不完整或有误。默认只查询、填充，不会提交；只有勾选“自动提交”或点击自动答题后才会操作平台提交与切换题目。若要无人值守自动答题，请同时开启“自动提交”和“提交后自动下一题”。</div>
      </div>
    </section>
  `;

  document.documentElement.appendChild(host);

  const $ = (selector) => shadow.querySelector(selector);
  const launcher = $("#launcher");
  const panel = $("#panel");
  const handle = $("#drag-handle");
  const tokenInput = $("#token");
  const toggleTokenButton = $("#toggle-token");
  const forgetTokenButton = $("#forget-token");
  const aiProviderSelect = $("#ai-provider");
  const aiEndpointInput = $("#ai-endpoint");
  const aiModelInput = $("#ai-model");
  const aiKeyInput = $("#ai-key");
  const toggleAiKeyButton = $("#toggle-ai-key");
  const aiFallbackCheckbox = $("#ai-fallback");
  const testAiButton = $("#test-ai");
  const questionInput = $("#question");
  const charCount = $("#char-count");
  const currentLabel = $("#current-label");
  const questionSection = $("#question-section");
  const questionSummary = $("#question-summary");
  const questionList = $("#question-list");
  const selectAllButton = $("#select-all");
  const selectNoneButton = $("#select-none");
  const selectTailButton = $("#select-tail");
  const reloadButton = $("#reload");
  const askButton = $("#ask");
  const askAllButton = $("#ask-all");
  const copyButton = $("#copy");
  const clearButton = $("#clear");
  const autoFillCheckbox = $("#autofill");
  const fillButton = $("#fill-page");
  const autoSubmitCheckbox = $("#auto-submit");
  const autoNextCheckbox = $("#auto-next");
  const autoRunButton = $("#auto-run");
  const completionSoundCheckbox = $("#completion-sound");
  const testSoundButton = $("#test-sound");
  const collapseButton = $("#collapse");
  const closeButton = $("#close");
  const statusNode = $("#status");
  const answerCard = $("#answer-card");
  const answerHeading = $("#answer-heading");
  const answerSummary = $("#answer-summary");
  const answerList = $("#answer-list");
  const answerKind = $("#answer-kind");

  tokenInput.value = String(GM_getValue(STORAGE.token, "") || "");
  autoFillCheckbox.checked = Boolean(GM_getValue(STORAGE.autofill, true));
  autoSubmitCheckbox.checked = Boolean(GM_getValue(STORAGE.autoSubmit, false));
  autoNextCheckbox.checked = Boolean(GM_getValue(STORAGE.autoNext, false));
  aiFallbackCheckbox.checked = Boolean(GM_getValue(STORAGE.aiFallback, true));
  completionSoundCheckbox.checked = Boolean(GM_getValue(STORAGE.sound, true));

  let aiProfiles = {};
  try {
    aiProfiles = JSON.parse(GM_getValue(STORAGE.aiProfiles, "{}")) || {};
  } catch {
    aiProfiles = {};
  }
  const storedProvider = String(GM_getValue(STORAGE.aiProvider, "deepseek"));
  aiProviderSelect.value = AI_PROVIDERS[storedProvider]
    ? storedProvider
    : "deepseek";
  let activeAiProfileKey = aiProviderSelect.value;

  function currentAiProviderKey() {
    return AI_PROVIDERS[aiProviderSelect.value]
      ? aiProviderSelect.value
      : "deepseek";
  }

  function applyAiProfile(providerKey) {
    const preset = AI_PROVIDERS[providerKey] || AI_PROVIDERS.deepseek;
    const saved = aiProfiles[providerKey] || {};
    aiEndpointInput.value = String(saved.endpoint ?? preset.endpoint ?? "");
    aiModelInput.value = String(saved.model ?? preset.model ?? "");
    aiKeyInput.value = String(saved.key ?? "");
    aiKeyInput.type = "password";
    toggleAiKeyButton.textContent = "显示";
  }

  function persistAiProfile(providerKey = currentAiProviderKey()) {
    aiProfiles[providerKey] = {
      endpoint: aiEndpointInput.value.trim(),
      model: aiModelInput.value.trim(),
      key: aiKeyInput.value.trim(),
    };
    GM_setValue(STORAGE.aiProfiles, JSON.stringify(aiProfiles));
    GM_setValue(STORAGE.aiProvider, providerKey);
  }

  applyAiProfile(currentAiProviderKey());

  let currentPosition = null;
  let dragState = null;

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), Math.max(min, max));
  }

  function defaultPosition() {
    const rect = panel.getBoundingClientRect();
    const width = rect.width || Math.min(456, window.innerWidth - 16);
    return {
      x: Math.max(EDGE_GAP, window.innerWidth - width - 24),
      y: 72,
    };
  }

  function fitPosition(x, y) {
    const rect = panel.getBoundingClientRect();
    const width = rect.width || Math.min(456, window.innerWidth - 16);
    const height = rect.height || 420;
    const maxX = Math.max(EDGE_GAP, window.innerWidth - width - EDGE_GAP);
    const maxY = Math.max(EDGE_GAP, window.innerHeight - Math.min(height, window.innerHeight - EDGE_GAP * 2) - EDGE_GAP);
    return {
      x: clamp(Number(x) || 0, EDGE_GAP, maxX),
      y: clamp(Number(y) || 0, EDGE_GAP, maxY),
    };
  }

  function placePanel(x, y, persist = false) {
    currentPosition = fitPosition(x, y);
    panel.style.left = `${currentPosition.x}px`;
    panel.style.top = `${currentPosition.y}px`;
    if (persist) GM_setValue(STORAGE.position, JSON.stringify(currentPosition));
  }

  function setStatus(text, type = "info") {
    statusNode.textContent = text;
    statusNode.className = `status ${type}`;
  }

  function updateCharCount() {
    const count = questionInput.value.length;
    charCount.textContent = `${count} 字`;
    charCount.className = count > 12000 ? "meta warn" : "meta";
    charCount.title =
      count > 12000
        ? "题干较长，可能触发接口长度限制；建议只保留题干、输入输出格式和必要样例。"
        : "";
  }

  function getCompletionAudioContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!completionAudioContext || completionAudioContext.state === "closed") {
      completionAudioContext = new AudioContextClass();
    }
    return completionAudioContext;
  }

  function primeCompletionSound() {
    if (!completionSoundCheckbox.checked) return null;
    const context = getCompletionAudioContext();
    if (context?.state === "suspended" && typeof context.resume === "function") {
      try {
        context.resume()?.catch?.(() => {});
      } catch {
        // 浏览器拒绝提前激活音频时，后续播放会自动尝试恢复。
      }
    }
    return context;
  }

  function playCompletionSound() {
    if (!completionSoundCheckbox.checked) return false;
    const context = primeCompletionSound();
    if (!context) return false;
    if (context.state === "suspended" && typeof context.resume === "function") {
      try {
        context.resume()?.catch?.(() => {});
      } catch {
        // 播放仍会继续尝试；不支持 Web Audio 时静默忽略。
      }
    }

    const startAt = Number(context.currentTime) || 0;
    const notes = [
      { frequency: 880, offset: 0, duration: 0.13 },
      { frequency: 1174.66, offset: 0.16, duration: 0.2 },
    ];
    try {
      for (const note of notes) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const noteStart = startAt + note.offset;
        const noteEnd = noteStart + note.duration;
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(note.frequency, noteStart);
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.exponentialRampToValueAtTime(0.12, noteStart + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(noteStart);
        oscillator.stop(noteEnd + 0.03);
      }
      return true;
    } catch {
      return false;
    }
  }

  function clearAnswer() {
    lastAnswer = "";
    displayedResults = [];
    activeBatchTotal = 0;
    answerList.replaceChildren();
    answerSummary.replaceChildren();
    answerSummary.hidden = true;
    answerKind.textContent = "";
    answerHeading.textContent = "参考内容";
    answerCard.hidden = true;
    copyButton.disabled = true;
    copyButton.textContent = "复制参考内容";
    fillButton.disabled = true;
    for (const question of extractedQuestions) {
      questionStates.set(question.id, { text: "待查询", type: "" });
    }
    for (const stateNode of questionList.querySelectorAll(".question-state")) {
      stateNode.textContent = "待查询";
      stateNode.className = "question-state";
    }
  }

  function typeLabel(type) {
    return (
      {
        single: "单选题",
        multiple: "多选题",
        judgement: "判断题",
        programming: "编程题",
        function: "函数题",
        unknown: "编程/综合题",
      }[type] || "题目"
    );
  }

  function getQuestionDraft(question) {
    return questionDrafts.has(question.id)
      ? questionDrafts.get(question.id)
      : question.text;
  }

  function rememberActiveDraft() {
    if (!activeQuestionId) return;
    if (!extractedQuestions.some((question) => question.id === activeQuestionId)) return;
    questionDrafts.set(activeQuestionId, questionInput.value);
  }

  function refreshActionState() {
    const selectedCount = extractedQuestions.filter((question) =>
      selectedQuestionIds.has(question.id)
    ).length;
    const isBusy = Boolean(busyMode);

    questionSummary.textContent =
      extractedQuestions.length > 1
        ? `${extractedQuestions.length} 道题 · 已选 ${selectedCount} 道`
        : "";
    questionSection.hidden = extractedQuestions.length <= 1;
    askAllButton.hidden = extractedQuestions.length <= 1;

    if (busyMode === "batch") {
      askAllButton.disabled = batchCancelRequested;
      askAllButton.textContent = batchCancelRequested
        ? "正在停止…"
        : "停止批量查询";
    } else {
      askAllButton.disabled = isBusy || selectedCount === 0;
      askAllButton.textContent = `批量查询已选（${selectedCount} 道）`;
    }

    askButton.disabled = isBusy;
    askButton.textContent =
      busyMode === "single"
        ? autoSubmitCheckbox.checked
          ? "正在查询并提交…"
          : "正在查询…"
        : autoSubmitCheckbox.checked
          ? "查询并自动提交当前题"
          : "查询当前题";
    if (busyMode === "auto") {
      autoRunButton.disabled = batchCancelRequested;
      autoRunButton.textContent = batchCancelRequested
        ? "正在停止…"
        : "停止自动答题";
    } else {
      autoRunButton.disabled =
        isBusy || !autoSubmitCheckbox.checked || !autoNextCheckbox.checked;
      autoRunButton.textContent = "自动答题（当前到末尾）";
    }
    reloadButton.disabled = isBusy;
    clearButton.disabled = isBusy;
    questionInput.disabled = isBusy;
    selectAllButton.disabled =
      isBusy || selectedCount === extractedQuestions.length;
    selectNoneButton.disabled = isBusy || selectedCount === 0;
    selectTailButton.disabled = isBusy || !activeQuestionId;
    copyButton.disabled = !lastAnswer || isBusy;
    autoFillCheckbox.disabled = isBusy;
    autoSubmitCheckbox.disabled = isBusy;
    autoNextCheckbox.disabled = isBusy;
    aiProviderSelect.disabled = isBusy;
    aiEndpointInput.disabled = isBusy;
    aiModelInput.disabled = isBusy;
    aiKeyInput.disabled = isBusy;
    aiFallbackCheckbox.disabled = isBusy;
    testAiButton.disabled = isBusy;
    completionSoundCheckbox.disabled = isBusy;
    testSoundButton.disabled = isBusy;
    const canFillActive = Boolean(
      !isBusy &&
        activeQuestionId &&
        displayedResults.some(
          (result) => result.id === activeQuestionId && result.answer
        )
    );
    fillButton.disabled = !canFillActive;
  }

  function renderQuestionList() {
    questionList.replaceChildren();

    if (extractedQuestions.length <= 1) {
      refreshActionState();
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const question of extractedQuestions) {
      const item = document.createElement("div");
      item.className = `question-item${
        question.id === activeQuestionId ? " active" : ""
      }`;
      item.dataset.questionId = question.id;

      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.className = "question-check";
      checkbox.checked = selectedQuestionIds.has(question.id);
      checkbox.disabled = Boolean(busyMode);
      checkbox.setAttribute("aria-label", `选择${question.title}`);

      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "question-open";
      openButton.dataset.questionId = question.id;
      openButton.title = question.title;

      const number = document.createElement("span");
      number.className = "question-number";
      number.textContent = question.number;
      const title = document.createElement("span");
      title.className = "question-title";
      title.textContent = question.summary;
      openButton.append(number, title);

      const state = questionStates.get(question.id) || {
        text: "待查询",
        type: "",
      };
      const stateNode = document.createElement("span");
      stateNode.className = `question-state${state.type ? ` ${state.type}` : ""}`;
      stateNode.textContent = state.text;

      item.append(checkbox, openButton, stateNode);
      fragment.appendChild(item);
    }
    questionList.appendChild(fragment);
    refreshActionState();
  }

  function setQuestionState(id, text, type = "") {
    if (!id) return;
    questionStates.set(id, { text, type });
    const item = Array.from(questionList.children).find(
      (node) => node.dataset.questionId === id
    );
    const stateNode = item?.querySelector(".question-state");
    if (!stateNode) return;
    stateNode.textContent = text;
    stateNode.className = `question-state${type ? ` ${type}` : ""}`;
  }

  function activateQuestion(id, scrollToResult = false) {
    const question = extractedQuestions.find((item) => item.id === id);
    if (!question) return false;

    rememberActiveDraft();
    activeQuestionId = question.id;
    currentExtraction = question;
    questionInput.value = getQuestionDraft(question);
    currentLabel.textContent = `当前题目 · ${question.number}`;
    updateCharCount();

    for (const item of questionList.children) {
      item.classList.toggle("active", item.dataset.questionId === id);
    }
    if (scrollToResult) {
      const resultNode = Array.from(answerList.children).find(
        (node) => node.dataset.questionId === id
      );
      resultNode?.scrollIntoView({ block: "nearest" });
    }
    refreshActionState();
    return true;
  }

  function resetAllQuestions() {
    rememberActiveDraft();
    extractedQuestions = [];
    activeQuestionId = "";
    currentExtraction = null;
    questionDrafts.clear();
    selectedQuestionIds.clear();
    questionStates.clear();
    currentLabel.textContent = "当前题目";
    renderQuestionList();
  }

  function loadQuestionFromPage(
    force = false,
    quiet = false,
    preferredQuestionId = ""
  ) {
    const extracted = extractProblems();
    const samePage = lastLoadedUrl === location.href;

    if (!extracted.length) {
      if (!quiet && !questionInput.value.trim()) {
        setStatus(
          "当前页面没有识别到题目。答题页请等题目加载完成后点“重新读取”；也可以直接把题干粘贴到上方文本框。",
          "error"
        );
      }
      return false;
    }

    if (!force && samePage && extractedQuestions.length) {
      return false;
    }

    rememberActiveDraft();
    const isNewPage = !samePage;
    const previousIds = new Set(extractedQuestions.map((question) => question.id));
    const nextIds = new Set(extracted.map((question) => question.id));

    clearAnswer();
    if (isNewPage) {
      selectedQuestionIds.clear();
    } else {
      for (const id of Array.from(selectedQuestionIds)) {
        if (!nextIds.has(id)) selectedQuestionIds.delete(id);
      }
    }

    questionStates.clear();
    questionDrafts.clear();
    extractedQuestions = extracted;
    for (const question of extractedQuestions) {
      questionDrafts.set(question.id, question.text);
      questionStates.set(question.id, { text: "待查询", type: "" });
      if (isNewPage || !previousIds.has(question.id)) {
        selectedQuestionIds.add(question.id);
      }
    }

    const preferred =
      extractedQuestions.find(
        (question) =>
          question.id === preferredQuestionId || question.id === activeQuestionId
      ) || bestVisibleQuestion(extractedQuestions) || extractedQuestions[0];
    activeQuestionId = preferred.id;
    currentExtraction = preferred;
    lastLoadedUrl = location.href;
    questionInput.value = getQuestionDraft(preferred);
    currentLabel.textContent = `当前题目 · ${preferred.number}`;
    renderQuestionList();
    updateCharCount();

    if (!quiet) {
      if (extractedQuestions.length > 1) {
        const typeCounts = new Map();
        for (const question of extractedQuestions) {
          typeCounts.set(
            question.type,
            (typeCounts.get(question.type) || 0) + 1
          );
        }
        const summary = Array.from(typeCounts)
          .map(([type, count]) => `${count} 道${typeLabel(type)}`)
          .join("、");
        setStatus(
          `已读取 ${extractedQuestions.length} 道题目（${summary}）。默认已全选，可取消勾选后批量查询。`,
          "ok"
        );
      } else {
        setStatus(
          `已读取${typeLabel(preferred.type)}“${preferred.title}”。请核对内容后点击“查询当前题”。`,
          "ok"
        );
      }
    }
    return true;
  }

  function setOpen(open, persist = true) {
    if (open) {
      panel.hidden = false;
      launcher.setAttribute("aria-expanded", "true");
      const stored = GM_getValue(STORAGE.position, "");
      let position = null;
      try {
        position = stored ? JSON.parse(stored) : null;
      } catch {
        position = null;
      }
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
        position = defaultPosition();
      }
      requestAnimationFrame(() => {
        placePanel(position.x, position.y);
        loadQuestionFromPage(false);
      });
    } else {
      panel.hidden = true;
      launcher.setAttribute("aria-expanded", "false");
    }
    if (persist) GM_setValue(STORAGE.open, open);
  }

  function saveToken() {
    const token = tokenInput.value.trim();
    tokenInput.value = token;
    GM_setValue(STORAGE.token, token);
  }

  function parseResponse(response) {
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`题库服务返回 HTTP ${response.status}`);
    }
    try {
      return JSON.parse(response.responseText);
    } catch {
      throw new Error("题库返回的内容不是有效 JSON，可能被网关拦截或服务暂时异常");
    }
  }

  function encodeAnswer(value) {
    if (typeof value === "string") return value;
    if (value === null || value === undefined) return "";
    if (Array.isArray(value)) return value.map(encodeAnswer).join("\n");
    if (typeof value === "object") {
      try {
        return JSON.stringify(value, null, 2);
      } catch {
        return String(value);
      }
    }
    return String(value);
  }

  function normalizeOptionText(text, key = "") {
    let value = String(text || "").replace(/\u00a0/g, " ").trim();
    if (key) {
      const prefix = new RegExp(`^${key}\\s*[.．、:：)）]?\\s*`, "i");
      value = value.replace(prefix, "");
    }
    return value.replace(/\s+/g, " ").trim();
  }

  function getChoiceOptionEntries(question) {
    const root = question?.element;
    if (!root || !root.isConnected) return [];

    const allInputs = Array.from(
      root.querySelectorAll(OPTION_INPUT_SELECTOR)
    ).filter((input) => {
      const info = optionInputInfo(input);
      return Boolean(info);
    });
    const expectedKind =
      question.sourceKind || (question.type === "multiple" ? "checkbox" : "radio");
    let inputs = allInputs.filter(
      (input) => optionInputInfo(input)?.kind === expectedKind
    );
    if (question.sourceQuestionId) {
      const exactInputs = inputs.filter(
        (input) =>
          optionInputInfo(input)?.questionId === question.sourceQuestionId
      );
      if (exactInputs.length) inputs = exactInputs;
    }
    if (!inputs.length) inputs = allInputs;

    const usedKeys = new Set();
    return inputs.map((input, index) => {
      const info = optionInputInfo(input) || {};
      const rawKey = String(info.optionKey || "");
      let holder = input.parentElement;
      let rawLabel = "";
      for (
        let depth = 0;
        holder && holder !== root && depth < 5;
        depth += 1, holder = holder.parentElement
      ) {
        const holderInputs = holder.querySelectorAll(OPTION_INPUT_SELECTOR);
        const text = String(holder.innerText || holder.textContent || "").trim();
        if (holderInputs.length === 1 && text) {
          rawLabel = text;
          break;
        }
      }
      if (!rawLabel && input.closest("label")) {
        rawLabel = String(input.closest("label").innerText || "").trim();
      }
      let key = "";

      if (/^[A-Za-z]$/.test(rawKey) && !usedKeys.has(rawKey.toUpperCase())) {
        key = rawKey.toUpperCase();
      } else {
        const labelKey = rawLabel.match(/^([A-ZＡ-Ｚ])\s*[.．、:：)）\s]/)?.[1];
        if (labelKey && !usedKeys.has(labelKey)) key = labelKey;
      }
      if (!key) {
        for (let offset = 0; offset < 26; offset += 1) {
          const candidate = String.fromCharCode(65 + ((index + offset) % 26));
          if (!usedKeys.has(candidate)) {
            key = candidate;
            break;
          }
        }
      }
      usedKeys.add(key);
      return {
        key,
        input,
        labelText: normalizeOptionText(rawLabel, key),
      };
    });
  }

  function setNativeChecked(input, desired) {
    if (input.checked !== desired) input.click();
    if (input.checked !== desired) {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "checked"
      )?.set;
      setter?.call(input, desired);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function matchBooleanOption(token, entries, isJudgement) {
    const compact = String(token || "")
      .replace(/[\s`*_]/g, "")
      .toLowerCase();
    if (!compact) return null;

    const trueTokens = new Set([
      "正确",
      "对",
      "是",
      "√",
      "✓",
      "true",
      "yes",
    ]);
    const falseTokens = new Set([
      "错误",
      "不正确",
      "错",
      "否",
      "×",
      "✗",
      "false",
      "no",
    ]);
    if (isJudgement) {
      trueTokens.add("t");
      falseTokens.add("f");
    }

    let expected = "";
    if (trueTokens.has(compact)) expected = "true";
    else if (falseTokens.has(compact)) expected = "false";
    else return null;

    const labels = entries.map((entry) => ({
      entry,
      label: normalizeOptionText(entry.labelText, entry.key).toLowerCase(),
    }));
    const exact = labels.filter(({ label }) => {
      if (expected === "true") {
        return ["正确", "对", "是", "√", "✓", "true", "yes", "t"].includes(label);
      }
      return [
        "错误",
        "不正确",
        "错",
        "否",
        "×",
        "✗",
        "false",
        "no",
        "f",
      ].includes(label);
    });
    if (exact.length === 1) return exact[0].entry;

    const matched = labels.filter(({ label }) => {
      const hasFalse =
        /不正确|错误|错|否|×|✗|false|^no$|^f$/.test(label);
      const hasTrue = /正确|对|是|√|✓|true|yes|^t$/.test(label);
      return expected === "true" ? hasTrue && !hasFalse : hasFalse;
    });
    return matched.length === 1 ? matched[0].entry : null;
  }

  function parseChoiceCandidate(candidate, entries, question) {
    const keyMap = new Map(entries.map((entry) => [entry.key, entry]));
    const allowMultiple = question.type === "multiple";
    const isJudgement = question.type === "judgement";
    const cleaned = String(candidate || "")
      .replace(/[`*_]/g, "")
      .replace(/^[\s:：,，]+|[\s:：,，]+$/g, "")
      .replace(
        /^(?:最终|标准|正确|参考)?(?:答案|选项)\s*(?:是|为|应为|应该是|应选|选择|选)?\s*[:：]?\s*/i,
        ""
      )
      .trim();
    if (!cleaned) return null;

    const booleanEntry = matchBooleanOption(cleaned, entries, isJudgement);
    if (booleanEntry) return [booleanEntry.key];

    const sequencePattern =
      /^([A-Za-z](?:[\s,，、;；/|+和与]*[A-Za-z])*)(?=$|[\s.．、:：)）]|选项|项|为|是|正确|错误|对|错)/;
    const sequenceMatch = cleaned.match(sequencePattern);
    if (sequenceMatch) {
      const sequence = sequenceMatch[1];
      const compact = sequence.replace(/\s+/g, "").toUpperCase();
      const looksLikeWord =
        compact.length > 1 &&
        sequence === sequence.toLowerCase() &&
        !/[\s,，、;；/|+和与]/.test(sequence);
      const letters = compact.match(/[A-Z]/g) || [];
      if (
        !looksLikeWord &&
        letters.length &&
        letters.length <= Math.min(8, entries.length) &&
        letters.every((letter) => keyMap.has(letter))
      ) {
        const unique = Array.from(new Set(letters));
        if (allowMultiple || unique.length === 1) return unique;
      }
    }

    const direct = entries.find((entry) => {
      const label = normalizeOptionText(entry.labelText, entry.key).toLowerCase();
      return label && label === cleaned.toLowerCase();
    });
    return direct ? [direct.key] : null;
  }

  function normalizeForMatch(value) {
    return String(value || "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(
        /[\s\u3000，。、；：,.!?！？"'“”‘’（）()《》【】\[\]{}<>—\-_/\\#+·•…~`|:;]/g,
        ""
      );
  }

  function extractPositiveOptionKeys(rawAnswer, entries) {
    const knownKeys = new Set(entries.map((entry) => entry.key));
    const found = new Set();
    const positiveRelation =
      /(?:选项\s*)?([A-Z](?:\s*(?:[、,，和与/]|以及)\s*(?:选项\s*)?[A-Z])*)\s*(?:项|选项)?\s*(?:是|为|均|都|也)?\s*(?:正确的?|符合(?:题意)?|属于|应选|可选(?:的)?|可以选)/g;

    for (const match of String(rawAnswer || "").matchAll(positiveRelation)) {
      const before = String(rawAnswer || "").slice(
        Math.max(0, match.index - 5),
        match.index
      );
      if (/(?:不|非|错误|排除|不是|并非)\s*$/.test(before)) continue;
      const letters = match[1].match(/[A-Z]/g) || [];
      if (
        letters.length &&
        letters.every((letter) => knownKeys.has(letter))
      ) {
        for (const letter of letters) found.add(letter);
      }
    }
    return found.size ? Array.from(found) : null;
  }

  function optionTextMatchScore(entry, clauses) {
    const label = normalizeOptionText(entry.labelText, entry.key);
    const normalizedLabel = normalizeForMatch(label);
    if (normalizedLabel.length < 2 || !clauses.length) return 0;

    const segments = label
      .split(/[：:；;，,。.!?！？（）()\n]/)
      .map(normalizeForMatch)
      .filter((segment) => segment.length >= 3);
    const optionBigrams = [];
    for (let index = 0; index < normalizedLabel.length - 1; index += 1) {
      optionBigrams.push(normalizedLabel.slice(index, index + 2));
    }

    const scoreText = (normalizedText) => {
      if (normalizedText.includes(normalizedLabel)) return 1;
      let segmentScore = 0;
      for (const segment of segments) {
        if (normalizedLabel.length >= 7 && normalizedText.includes(segment)) {
          segmentScore = Math.max(
            segmentScore,
            0.72 +
              Math.min(0.2, (segment.length / normalizedLabel.length) * 0.2)
          );
        }
      }
      if (segmentScore) return segmentScore;
      if (normalizedLabel.length <= 2) return 0;
      const matched = optionBigrams.filter((bigram) =>
        normalizedText.includes(bigram)
      ).length;
      const coverage = matched / optionBigrams.length;
      return matched >= 2 && coverage >= 0.58 ? coverage * 0.9 : 0;
    };

    let bestPositive = 0;
    for (const clause of clauses) {
      const score = scoreText(clause.text);
      if (!score) continue;
      if (clause.negative) continue;
      bestPositive = Math.max(bestPositive, score);
    }
    return bestPositive;
  }

  function matchChoiceKeysByOptionText(rawAnswer, entries, question) {
    const clauses = String(rawAnswer || "")
      .split(/[,，。；;！!？?\n#]+/)
      .map((part) => ({
        text: normalizeForMatch(part),
        negative:
          /不属于|不包括|不是|并非|错误|不正确|不符合|不应选|不能选|排除|不选/.test(
            part
          ),
      }))
      .filter((clause) => clause.text.length >= 2);
    if (!clauses.length) return null;
    const scored = entries
      .map((entry) => ({
        entry,
        score: optionTextMatchScore(entry, clauses),
      }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return null;

    if (question.type === "multiple") {
      const selected = scored.filter((item) => item.score >= 0.68);
      if (!selected.length) return null;
      const selectedKeys = new Set(
        selected.map((item) => item.entry.key)
      );
      return entries
        .filter((entry) => selectedKeys.has(entry.key))
        .map((entry) => entry.key);
    }

    const [best, second] = scored;
    if (best.score >= 0.86 && (!second || best.score - second.score >= 0.14)) {
      return [best.entry.key];
    }
    if (best.score === 1 && !second) return [best.entry.key];
    return null;
  }

  function extractChoiceKeys(rawAnswer, entries, question) {
    const raw = String(rawAnswer || "").replace(/\r/g, "").trim();
    if (!raw || !entries.length) return null;

    const candidates = [];
    const answerLabel =
      /(?:正确答案|参考答案|标准答案|最终答案|正确选项|应选项|答案)\s*(?:是|为|应为|应该是|选)?\s*[:：]?\s*([^\n。；;]{1,48})/gi;
    const answerMatches = Array.from(raw.matchAll(answerLabel));
    for (let index = answerMatches.length - 1; index >= 0; index -= 1) {
      candidates.push(answerMatches[index][1]);
    }

    const lineLead =
      /^[ \t]*(?:故选|应选|选择|选)\s*[:：]?\s*([^\n。；;]{1,48})/gim;
    for (const match of raw.matchAll(lineLead)) candidates.push(match[1]);

    for (const candidate of candidates) {
      const keys = parseChoiceCandidate(candidate, entries, question);
      if (keys?.length) return keys;
    }

    const positiveKeys = extractPositiveOptionKeys(raw, entries);
    if (positiveKeys?.length) return positiveKeys;

    const strongCandidateCount = candidates.length;
    if (raw.length <= 32) candidates.push(raw);
    for (const line of raw.split("\n")) {
      const trimmed = line.trim();
      if (trimmed && trimmed.length <= 36) candidates.push(trimmed);
    }

    for (const candidate of candidates.slice(strongCandidateCount)) {
      const keys = parseChoiceCandidate(candidate, entries, question);
      if (keys?.length) return keys;
    }
    return null;
  }

  function fillChoiceQuestion(question, rawAnswer) {
    const entries = getChoiceOptionEntries(question);
    if (!entries.length) {
      return {
        ok: false,
        message: "没有在当前题目中找到可填写的选项控件",
      };
    }
    if (entries.some((entry) => entry.input.disabled)) {
      return {
        ok: false,
        message: "选项控件处于禁用状态，无法自动选择",
      };
    }

    let keys = extractChoiceKeys(rawAnswer, entries, question);
    let matchedByOptionText = false;
    if (!keys?.length) {
      keys = matchChoiceKeysByOptionText(rawAnswer, entries, question);
      matchedByOptionText = Boolean(keys?.length);
    }
    if (!keys?.length) {
      return {
        ok: false,
        message:
          "参考内容既没有明确的选项字母，也无法可靠对应到任一选项文字",
      };
    }

    const desired = new Set(keys);
    for (const entry of entries) {
      setNativeChecked(entry.input, desired.has(entry.key));
    }
    const allCorrect = entries.every(
      (entry) => entry.input.checked === desired.has(entry.key)
    );
    if (!allCorrect) {
      return {
        ok: false,
        message: "已尝试选择，但页面控件状态未按预期更新，请手动确认",
      };
    }
    return {
      ok: true,
      count: desired.size,
      method: matchedByOptionText ? "option-text" : "explicit",
      message:
        matchedByOptionText
          ? `根据参考答案文字匹配并选择 ${keys.join("、")}`
          : desired.size === 1
            ? `已自动选择选项 ${keys[0]}`
            : `已自动选择选项 ${keys.join("、")}`,
    };
  }

  function normalizeCodeNewlines(value) {
    return String(value ?? "").replace(/\r\n?/g, "\n");
  }

  function trimBlankLines(lines) {
    let start = 0;
    let end = lines.length;
    while (start < end && !lines[start].trim()) start += 1;
    while (end > start && !lines[end - 1].trim()) end -= 1;
    return lines.slice(start, end).join("\n");
  }

  function stripFenceIndent(line, count) {
    let index = 0;
    while (index < count && line[index] === " ") index += 1;
    return line.slice(index);
  }

  function extractFencedCodeBlocks(raw) {
    const lines = normalizeCodeNewlines(raw).split("\n");
    const blocks = [];
    let fence = null;
    let buffer = [];

    for (const line of lines) {
      if (!fence) {
        const opening = line.match(/^([ ]{0,3})(`{3,}|~{3,})(.*)$/);
        if (!opening) continue;
        // 反引号围栏的信息串中不能再出现反引号；否则它是普通行内文本。
        if (opening[2][0] === "`" && opening[3].includes("`")) continue;
        fence = {
          character: opening[2][0],
          length: opening[2].length,
          indent: opening[1].length,
        };
        buffer = [];
        continue;
      }

      const closing = line.match(/^[ ]{0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closing &&
        closing[1][0] === fence.character &&
        closing[1].length >= fence.length
      ) {
        const code = trimBlankLines(buffer);
        if (code.trim()) blocks.push(code);
        fence = null;
        buffer = [];
      } else {
        buffer.push(stripFenceIndent(line, fence.indent));
      }
    }
    return blocks;
  }

  // 将无围栏回复中的说明文字和代码行分开。AI 搜题有时只返回自然语言
  // 开场白加数行代码，并不提供 Markdown 或 HTML 代码块。
  function classifyUnfencedLine(line) {
    const text = String(line || "").trim();
    if (!text) return "blank";
    if (/^#!\/[^\s]+(?:\s|$)/.test(text)) return "code";
    if (/^(?:\/\/|\/\*|\*\/|\*|<!--|--(?:\s|$)|;)/.test(text)) {
      return "comment";
    }
    if (/^#(?!\s*(?:include|define|undef|if|ifdef|ifndef|elif|else|endif|pragma|error)\b)/.test(text)) {
      return "comment";
    }
    if (/^#\s*(?:include|define|undef|if|ifdef|ifndef|elif|else|endif|pragma|error)\b/.test(text)) {
      return "code";
    }

    // Python、JavaScript 等语言的导入、函数、类与装饰器。
    if (
      /^(?:from\s+[\w.]+\s+import\s+|import\s+(?:[\w.*]+|["'{])|(?:async\s+)?def\s+[A-Za-z_]\w*\s*\(|class\s+[A-Za-z_]\w*(?:\s*\([^)]*\))?\s*:|@[A-Za-z_][\w.]*(?:\([^)]*\))?$)/.test(
        text
      )
    ) {
      return "code";
    }
    if (
      /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+[A-Za-z_$][\w$]*\s*\(|^(?:export\s+)?(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=/.test(
        text
      )
    ) {
      return "code";
    }

    // C、C++、Java、C# 等语言的类型声明与函数定义。
    if (
      /^(?:(?:public|private|protected|static|final|abstract|synchronized|native|virtual|inline|friend|extern|constexpr|const|volatile|register|unsigned|signed|long|short)\s+)*(?:class|struct|interface|enum|record|union|namespace)\s+[A-Za-z_]\w*/.test(
        text
      ) ||
      /^(?:(?:public|private|protected|static|final|abstract|synchronized|native|virtual|inline|friend|extern|constexpr|const|volatile|register|unsigned|signed|long|short)\s+)*(?:void|int|char|float|double|bool|boolean|byte|size_t|string|auto)\s+\*?[A-Za-z_]\w*\s*(?:\([^;]*\)|\[[^\]]*\]|=[^=]|,|;|\{)/.test(
        text
      ) ||
      /^(?:typedef\b|using\s+\w+\s*=|(?:template\s*<.*>\s*)?namespace\s+\w+\s*\{)/.test(
        text
      )
    ) {
      return "code";
    }

    // 控制流必须带有代码标点，避免把自然的英文句子误认成代码。
    if (
      /^(?:if|elif|else\s+if|while|for|switch|catch|with|except)\b.*(?:[:{]|[)]\s*\{?)\s*$/.test(
        text
      ) ||
      /^(?:else|try|finally|do)\s*[:{]?$/.test(text) ||
      /^(?:case\s+.+:|default\s*:)/.test(text)
    ) {
      return "code";
    }
    if (
      /^(?:return|throw|raise|yield|assert|del)\b\s*(?:$|[;(]|[-+]?\d|None\b|null\b|true\b|false\b|new\b|this\b|[A-Za-z_$][\w$.[\]]*\s*(?:[(\[+\-*/%<>=!&|]|;|$))/.test(
        text
      ) ||
      /^(?:break|continue|pass)(?:;|$)/.test(text) ||
      /^(?:global|nonlocal)\s+[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*\s*$/.test(
        text
      )
    ) {
      return "code";
    }

    // 普通函数调用与常见输入输出语句，包括本题的 input()/print()。
    if (
      /^(?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*\s*\([\s\S]*\)\s*;?$/.test(
        text
      ) ||
      /^(?:std::)?(?:cout|cin|cerr)\s*(?:<<|>>)/.test(text) ||
      /^(?:System\.out|console|document|process|Math|JSON)\./.test(text)
    ) {
      return "code";
    }

    // 赋值、增量赋值与带下标的赋值（支持 Python 常见的 Unicode 标识符）。
    if (
      /^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*(?:\[[^\]]+\]|\.[\w$]+)*\s*(?:\+=|-=|\*=|\/=|%=|\/\/=|\*\*=|&=|\|=|\^=|>>=|<<=|=(?!=|>))/.test(
        text
      ) ||
      /^[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*(?:\s*,\s*[A-Za-z_$\u0080-\uffff][\w$\u0080-\uffff]*)+\s*=(?!=)/.test(
        text
      )
    ) {
      return "code";
    }

    // SQL、HTML 与简单的 CSS 规则。
    if (
      /^(?:WITH|SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+(?:TABLE|VIEW|INDEX|DATABASE)|ALTER\s+TABLE|DROP\s+(?:TABLE|VIEW|INDEX|DATABASE)|FROM|WHERE|JOIN|LEFT\s+JOIN|RIGHT\s+JOIN|INNER\s+JOIN|GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|UNION(?:\s+ALL)?|VALUES)\b/i.test(
        text
      ) ||
      /^<\/?[A-Za-z][^>]*>$/.test(text) ||
      /^[.#]?[A-Za-z][\w-]*(?:\s*[,>+~]\s*[.#]?[A-Za-z][\w-]*)*\s*\{\s*$/.test(
        text
      ) ||
      /^[A-Za-z-]+\s*:\s*[^;]+;\s*$/.test(text)
    ) {
      return "code";
    }

    if (/[;{}]\s*$/.test(text) && !/[。！？]$/.test(text)) return "code";
    if (/^[)\]}]+[;,]?$/.test(text)) return "code";
    return "text";
  }

  function isCodeContinuation(line, previousLine) {
    const text = String(line || "").trim();
    if (!text) return true;
    if (/^[ ]{2,}\S/.test(line)) return true;
    if (/^(?:\.|&&|\|\||[+\-*/%|&^])/.test(text)) return true;
    if (/^[)\]}]+[;,]?$/.test(text)) return true;
    return /[(\[{,=+\-*/%&|?:\\]\s*$/.test(
      String(previousLine || "").trimEnd()
    );
  }

  function extractUnfencedCodeBlocks(raw) {
    const lines = normalizeCodeNewlines(raw).split("\n");
    const candidates = [];
    let current = null;
    let pending = [];

    const finishCurrent = () => {
      if (!current) return;
      const code = trimBlankLines(current);
      if (code) candidates.push(code);
      current = null;
    };

    for (const line of lines) {
      const kind = classifyUnfencedLine(line);
      if (!current) {
        if (kind === "code") {
          current = pending.concat(line);
          pending = [];
        } else if (kind === "comment" || kind === "blank") {
          pending.push(line);
        } else {
          pending = [];
        }
        continue;
      }

      const previousLine = current[current.length - 1] || "";
      if (
        kind === "code" ||
        kind === "comment" ||
        kind === "blank" ||
        isCodeContinuation(line, previousLine)
      ) {
        current.push(line);
      } else {
        finishCurrent();
        pending = [];
      }
    }
    finishCurrent();
    return candidates;
  }

  function extractPlainFillValue(rawAnswer) {
    const raw = String(rawAnswer || "").replace(/\r/g, "").trim();
    const blocks = extractFencedCodeBlocks(raw);
    if (blocks.length === 1) return blocks[0].trim();
    return raw
      .replace(/^(?:参考答案|正确答案|标准答案|答案)\s*[:：]\s*/i, "")
      .trim();
  }

  function setNativeValue(element, value) {
    const prototype =
      element.tagName === "TEXTAREA"
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function compactCodeText(text) {
    return String(text || "").replace(/[\s\u200b\u200c\u200d\ufeff]+/g, "");
  }

  function isCodeMirrorView(candidate) {
    try {
      return Boolean(
        candidate &&
          candidate.dom instanceof Element &&
          candidate.state?.doc &&
          typeof candidate.state.doc.toString === "function" &&
          typeof candidate.dispatch === "function"
      );
    } catch {
      return false;
    }
  }

  function codeMirrorViewFromReactNode(node) {
    if (!(node instanceof Element)) return null;
    for (const key of Object.keys(node)) {
      if (
        !key.startsWith("__reactFiber$") &&
        !key.startsWith("__reactInternalInstance$")
      ) {
        continue;
      }
      let fiber;
      try {
        fiber = node[key];
      } catch {
        continue;
      }
      for (
        let depth = 0;
        fiber && depth < 50;
        depth += 1, fiber = fiber.return
      ) {
        const instance = fiber.stateNode;
        if (isCodeMirrorView(instance)) return instance;
        if (!instance || typeof instance !== "object") continue;
        for (const property of [
          "codemirror",
          "codeMirror",
          "editorView",
          "view",
          "editor",
        ]) {
          try {
            if (isCodeMirrorView(instance[property])) return instance[property];
          } catch {
            // 个别组件属性可能是只读 getter，忽略后继续查找。
          }
        }
      }
    }
    return null;
  }

  function findCodeMirrorView(editor) {
    const cmEditor = editor?.closest?.(".cm-editor") || null;
    const candidates = [
      editor,
      cmEditor,
      cmEditor?.parentElement,
      cmEditor?.parentElement?.parentElement,
    ];
    for (const node of candidates) {
      const view = codeMirrorViewFromReactNode(node);
      if (view) return view;
    }
    return null;
  }

  // PTA 的批量输入限制只拦截带 input 用户事件标记的 CodeMirror 事务。
  // 直接派发不带该标记的文档替换事务时，站点的 updateListener 仍会执行
  // savedValue 与 onChange 同步，但不会进入超过 5 个非空白字符的回滚分支。
  function setCodeMirrorValue(editor, value) {
    const raw = String(value ?? "").replace(/\r\n?/g, "\n");
    if (!raw.trim() || !editor?.isConnected || !isVisible(editor)) return false;
    const view = findCodeMirrorView(editor);
    if (!view) return false;
    try {
      view.focus();
      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: raw,
        },
        selection: { anchor: raw.length },
        scrollIntoView: true,
      });
      return view.state.doc.toString() === raw;
    } catch {
      return false;
    }
  }

  // 编程题不再派发 paste 事件。execCommand("insertText") 走浏览器原生文本输入
  // 管线，CodeMirror 会把它当作普通 insertText 同步到内部文档；若站点限制单次
  // 插入长度，就自适应缩小块大小，仍不接受时明确失败，不回退到粘贴。
  function setCodeEditorValueByInput(editor, value) {
    const raw = String(value ?? "");
    const expected = compactCodeText(raw);
    if (!expected || !editor?.isConnected || !isVisible(editor)) return false;

    try {
      editor.focus({ preventScroll: true });
    } catch {
      editor.focus();
    }
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);
    try {
      document.execCommand("delete", false);
    } catch {
      // 即使 delete 不受支持，下面第一次 insertText 也会替换当前选区。
    }

    const moveCaretToEnd = () => {
      const activeSelection = window.getSelection();
      if (!activeSelection) return;
      const activeRange = document.createRange();
      activeRange.selectNodeContents(editor);
      activeRange.collapse(false);
      activeSelection.removeAllRanges();
      activeSelection.addRange(activeRange);
    };

    let offset = 0;
    // 兼容回退路径也按站点上限起步，避免触发一次已知会被回滚的提示。
    let chunkSize = 5;
    let guard = 0;
    const maxAttempts = raw.length * 3 + 512;

    while (offset < raw.length && guard < maxAttempts) {
      guard += 1;
      let next = Math.min(raw.length, offset + chunkSize);
      // 不拆开 UTF-16 代理对，避免把中文或符号写成半个字符。
      if (
        next < raw.length &&
        /[\ud800-\udbff]/.test(raw[next - 1]) &&
        /[\udc00-\udfff]/.test(raw[next])
      ) {
        next -= 1;
      }
      if (next <= offset) next = Math.min(raw.length, offset + 2);
      const chunk = raw.slice(offset, next);
      const before = compactCodeText(editor.textContent);
      try {
        document.execCommand("insertText", false, chunk);
      } catch {
        // 以编辑器实际文本有没有推进为准。
      }
      const after = compactCodeText(editor.textContent);
      const wanted = compactCodeText(raw.slice(0, next));
      if (after === wanted) {
        offset = next;
        continue;
      }

      // 某些限制会只接纳一个块的前半段。记录实际推进量后继续下一块。
      if (after.startsWith(before) && after.length > before.length) {
        const accepted = after.slice(before.length);
        let acceptedChars = 0;
        for (let index = 1; index <= chunk.length; index += 1) {
          if (compactCodeText(chunk.slice(0, index)) === accepted) {
            acceptedChars = index;
            break;
          }
        }
        if (acceptedChars > 0) {
          offset += acceptedChars;
          moveCaretToEnd();
          continue;
        }
      }

      if (chunkSize > 1) {
        chunkSize = Math.max(1, Math.floor(chunkSize / 2));
        moveCaretToEnd();
        continue;
      }
      return false;
    }

    return compactCodeText(editor.textContent) === expected;
  }

  function setContentEditableValue(editor, value) {
    editor.focus({ preventScroll: true });
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(editor);
    selection.removeAllRanges();
    selection.addRange(range);

    const compact = (text) => String(text || "").replace(/\s+/g, "");
    const expected = compact(value);
    const insertedCorrectly = (current) =>
      Boolean(
        expected &&
          current.includes(expected.slice(0, Math.min(24, expected.length)))
      );

    // 仅作非代码 contenteditable 的兼容回退；编程题的 .cm-content 已走
    // setCodeEditorValueByInput，不会进入这里，也不会触发 paste 事件。
    let pasted = false;
    try {
      const transfer = new DataTransfer();
      transfer.setData("text/plain", value);
      editor.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: transfer,
        })
      );
      pasted = insertedCorrectly(compact(editor.textContent));
    } catch {
      pasted = false;
    }
    if (pasted) return true;

    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, value);
    } catch {
      inserted = false;
    }
    let current = compact(editor.textContent);
    if (
      !inserted ||
      (expected &&
        !current.includes(expected.slice(0, Math.min(24, expected.length))))
    ) {
      editor.textContent = value;
      editor.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: value,
        })
      );
      current = compact(editor.textContent);
    }
    return insertedCorrectly(current);
  }

  function horizontallyBeside(leftNode, rightNode) {
    const leftRect = leftNode.getBoundingClientRect();
    const rightRect = rightNode.getBoundingClientRect();
    if (!leftRect.width || !rightRect.width || !leftRect.height || !rightRect.height) {
      return false;
    }
    const overlap =
      Math.min(leftRect.bottom, rightRect.bottom) -
      Math.max(leftRect.top, rightRect.top);
    const minHeight = Math.min(leftRect.height, rightRect.height);
    if (overlap < Math.min(24, minHeight * 0.2)) return false;
    const leftCenter = leftRect.left + leftRect.width / 2;
    const rightCenter = rightRect.left + rightRect.width / 2;
    return leftCenter < rightRect.left || rightCenter < leftRect.left;
  }

  // 从答案编辑器向上寻找“右栏”。当父容器的另一个可见子栏同时包含
  // 题目关键词且与当前栏左右并排时，当前子栏就是答题区，绝不从整个
  // document 盲目收集 contenteditable。
  function findAnswerPaneForEditor(editor) {
    let node = editor?.parentElement;
    for (let depth = 0; node && depth < 14; depth += 1, node = node.parentElement) {
      if (
        node === document.body ||
        node === document.documentElement ||
        node.tagName === "MAIN"
      ) {
        break;
      }
      const parent = node.parentElement;
      if (!parent || parent === document.body) break;
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node || !isVisible(sibling) || isOwnPanelNode(sibling)) continue;
        if (
          horizontallyBeside(sibling, node) &&
          markerCount(sibling.innerText || "") >= 1
        ) {
          return node;
        }
      }
    }
    return null;
  }

  function getTextFillTargets(question) {
    const root = question?.element;
    if (!root || !root.isConnected) {
      return { fields: [], editors: [], codeEditors: [] };
    }

    const collect = (scope) => {
      const fields = Array.from(
        scope.querySelectorAll(
          'input[type="text"],input:not([type]),textarea'
        )
      ).filter(
        (element) =>
          isVisible(element) &&
          !element.disabled &&
          !element.readOnly &&
          !optionInputInfo(element) &&
          !element.closest(".CodeMirror,.cm-editor,.monaco-editor") &&
          !isOwnPanelNode(element)
      );
      const editable = Array.from(
        scope.querySelectorAll('[contenteditable="true"]')
      ).filter(
        (element) =>
          isVisible(element) &&
          !element.disabled &&
          !element.getAttribute("aria-readonly") &&
          !element.closest(".cm-tooltip,.cm-panels,.monaco-editor .suggest-widget") &&
          !isOwnPanelNode(element)
      );
      const codeEditors = editable.filter(isCodeEditorSurface);
      // 编程题答案区优先写代码编辑器；即使工具栏里另有文本框，
      // 也不会把整段代码误塞进普通 input/textarea。
      const editors = codeEditors.length ? codeEditors : editable;
      return {
        fields: codeEditors.length ? [] : fields,
        editors,
        codeEditors,
      };
    };

    let targets = collect(root);
    if (
      !targets.fields.length &&
      !targets.editors.length &&
      question.kind === "written"
    ) {
      const pageCodeEditors = getEditableCodeSurfaces(document);
      if (pageCodeEditors.length) {
        const answerPane = findAnswerPaneForEditor(pageCodeEditors[0]);
        targets = collect(answerPane || document);
        if (!targets.editors.length && answerPane) targets = collect(document);
      } else {
        targets = collect(document);
        if (targets.fields.length + targets.editors.length !== 1) {
          return { fields: [], editors: [], codeEditors: [] };
        }
      }
    }
    return targets;
  }

  function fillWrittenQuestion(question, rawAnswer) {
    const { fields, editors, codeEditors } = getTextFillTargets(question);
    if (!fields.length && !editors.length) {
      return {
        ok: false,
        message: "没有找到可填写的文本输入框或代码编辑器",
      };
    }

    if (fields.length) {
      const value = extractPlainFillValue(rawAnswer);
      if (!value) {
        return { ok: false, message: "参考内容为空，未写入输入框" };
      }
      let values = [value];
      if (fields.length > 1) {
        values = value
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean);
        if (values.length !== fields.length) {
          return {
            ok: false,
            message: "页面有 " + fields.length + " 个输入框，但参考内容无法可靠拆成相同数量的答案",
          };
        }
      }
      fields.forEach((field, index) => setNativeValue(field, values[index]));
      return {
        ok: true,
        count: fields.length,
        message:
          fields.length === 1
            ? "已将参考内容写入输入框"
            : "已将参考答案分别写入 " + fields.length + " 个输入框",
      };
    }

    const fencedBlocks = extractFencedCodeBlocks(rawAnswer);
    const blocks = fencedBlocks.length
      ? fencedBlocks
      : extractUnfencedCodeBlocks(rawAnswer);
    if (blocks.length && blocks.length !== editors.length && editors.length > 1) {
      return {
        ok: false,
        message: "页面有 " + editors.length + " 个代码编辑器，但识别到 " + blocks.length + " 段代码",
      };
    }
    let codeValues;
    if (blocks.length) {
      codeValues =
        editors.length === 1
          ? [blocks.slice().sort((a, b) => b.length - a.length)[0]]
          : blocks;
    } else {
      return {
        ok: false,
        message: "参考内容中没有可识别的代码，未写入代码编辑器",
      };
    }
    if (codeValues.length !== editors.length) {
      return {
        ok: false,
        message: "代码编辑器数量（" + editors.length + "）与可写入的代码数量（" + codeValues.length + "）不一致",
      };
    }

    const inputOnly = codeEditors.length > 0;
    const written = editors.every((editor, index) =>
      inputOnly
        ? setCodeMirrorValue(editor, codeValues[index]) ||
          setCodeEditorValueByInput(editor, codeValues[index])
        : setContentEditableValue(editor, codeValues[index])
    );
    return written
      ? {
          ok: true,
          count: editors.length,
          method: inputOnly ? "codemirror-transaction" : "paste",
          message: inputOnly
            ? "已通过 CodeMirror 文档写入并同步参考代码（绕过单次输入长度限制）"
            : "已将参考代码写入编辑器",
        }
      : {
          ok: false,
          message: inputOnly
            ? "代码编辑器未接受文档写入或分段回退，请刷新题目页后重试"
            : "代码编辑器未接受写入，请手动粘贴参考代码",
        };
  }

  function fillQuestionOnPage(question, rawAnswer) {
    if (!question || !question.element || !question.element.isConnected) {
      return {
        ok: false,
        message: "题目所在页面结构已刷新，请先点击“重新读取”",
      };
    }
    if (!String(rawAnswer || "").trim()) {
      return { ok: false, message: "没有可填充的参考内容" };
    }
    return question.kind === "choice"
      ? fillChoiceQuestion(question, rawAnswer)
      : fillWrittenQuestion(question, rawAnswer);
  }

  function getAiConfigFromForm() {
    const providerKey = currentAiProviderKey();
    const preset = AI_PROVIDERS[providerKey] || AI_PROVIDERS.deepseek;
    return {
      providerKey,
      label: preset.label,
      protocol: preset.protocol,
      requireKey: Boolean(preset.requireKey),
      endpoint: aiEndpointInput.value.trim(),
      model: aiModelInput.value.trim(),
      key: aiKeyInput.value.trim(),
    };
  }

  function getAiConfigError(config) {
    if (!/^https?:\/\/[^/\s]+/i.test(config.endpoint)) {
      return "请填写完整的 http(s) API 地址";
    }
    if (!config.model) return "请填写模型名或推理接入点 ID";
    if (config.requireKey && !config.key) return "请填写 API Key";
    return "";
  }

  function detectCompilerHint() {
    const selectors = [
      ".compiler-select__single-value",
      ".compiler-select__control",
      ".CodingProblemAnswerForm_F6ICi [class*='singleValue']",
    ];
    for (const selector of selectors) {
      for (const node of document.querySelectorAll(selector)) {
        if (!isVisible(node) || isOwnPanelNode(node)) continue;
        const text = (node.innerText || node.textContent || "")
          .replace(/\s+/g, " ")
          .trim();
        if (text && text.length <= 120) return text;
      }
    }
    for (const select of document.querySelectorAll("select")) {
      if (!isVisible(select) || isOwnPanelNode(select)) continue;
      const option = select.options[select.selectedIndex];
      const text = (option?.textContent || select.value || "").trim();
      if (text && text.length <= 120) return text;
    }
    return "";
  }

  function buildAiSystemPrompt(question) {
    const type = question?.type || "unknown";
    const compilerHint = detectCompilerHint();
    const rules = {
      single:
        "单项选择题：只输出一行“答案：X”，其中 X 是一个选项字母，不要输出解析。",
      multiple:
        "多项选择题：只输出一行“答案：XYZ”，按字母升序写出全部正确选项，不要输出解析。",
      judgement:
        "判断题：只输出一行“答案：正确”或“答案：错误”，不要输出解析。",
      programming:
        "编程题：只输出一个 Markdown 代码块，内容是完整、可直接编译提交的程序；不要输出额外代码块或长篇解析。",
      function:
        "函数题/代码补全：只输出一个 Markdown 代码块，严格按题目模板补全函数或程序，保留所需头文件或声明；不要改动接口。",
      unknown:
        "综合/编程题：只给出可直接填入页面作答区的最终内容。若需要提交代码，只输出一个完整代码块；若是文字/填空答案，只输出最终答案本身。",
    };
    return [
      "你是严谨的 PTA 答题助手。请独立分析题目并给出可直接提交的最终答案，不要讨论规则或省略必要代码。",
      rules[type] || rules.unknown,
      compilerHint
        ? `页面当前编译器/语言提示：${compilerHint}。代码必须与它兼容。`
        : "如果题面指定语言，严格使用该语言；未指定时优先使用 C++17，并确保代码完整。",
      "选择题必须使用“答案：...”格式；编程题必须使用一个 fenced code block（``` 包裹）。",
    ].join("\n");
  }

  function buildAiUserPrompt(question, text) {
    const typeText = typeLabel(question?.type || "unknown");
    const compilerHint = detectCompilerHint();
    return [
      `题型：${typeText}`,
      ...(compilerHint ? [`页面编译器/语言：${compilerHint}`] : []),
      "题目如下：",
      text,
      "",
      "请直接输出最终答案。",
    ].join("\n");
  }

  function flattenAiContent(content) {
    if (typeof content === "string") return content;
    if (Array.isArray(content)) {
      return content
        .map((part) => {
          if (typeof part === "string") return part;
          if (!part || typeof part !== "object") return "";
          return (
            part.text ??
            part.output_text ??
            part.content ??
            part.value ??
            ""
          );
        })
        .filter((part) => typeof part === "string" && part.trim())
        .join("\n");
    }
    if (content && typeof content === "object") {
      return String(
        content.text ?? content.output_text ?? content.content ?? content.value ?? ""
      );
    }
    return "";
  }

  function extractAiResponseText(data) {
    if (!data || typeof data !== "object") return "";
    const direct = flattenAiContent(
      data.output_text ?? data.answer ?? data.data?.answer
    );
    if (direct.trim()) return direct.trim();

    const choice = Array.isArray(data.choices) ? data.choices[0] : null;
    if (choice) {
      const content = flattenAiContent(
        choice.message?.content ?? choice.message?.output_text ?? choice.text
      );
      if (content.trim()) return content.trim();
    }

    const outputGroups = [data.output, data.response?.output].filter(Array.isArray);
    for (const group of outputGroups) {
      const parts = [];
      for (const item of group) {
        if (!item || typeof item !== "object") continue;
        const content = flattenAiContent(item.content ?? item.message?.content);
        if (content.trim()) parts.push(content.trim());
      }
      if (parts.length) return parts.join("\n").trim();
    }

    return flattenAiContent(data.response?.output_text ?? data.result).trim();
  }

  function getAiErrorDetail(response, serviceLabel) {
    const raw = String(response?.responseText || "").trim();
    try {
      const parsed = JSON.parse(raw);
      const detail =
        parsed?.error?.message ||
        (typeof parsed?.error === "string" ? parsed.error : "") ||
        parsed?.message ||
        parsed?.detail ||
        "";
      if (detail) return String(detail).replace(/\s+/g, " ").slice(0, 360);
    } catch {
      // 非 JSON 响应直接截取文本。
    }
    return raw
      ? raw.replace(/\s+/g, " ").slice(0, 260)
      : `${serviceLabel} 未返回错误详情`;
  }

  async function performAiRequest(config, systemPrompt, userPrompt) {
    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ];
    const body =
      config.protocol === "responses"
        ? {
            model: config.model,
            instructions: systemPrompt,
            input: userPrompt,
          }
        : {
            model: config.model,
            messages,
            stream: false,
          };
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (config.key) headers.Authorization = `Bearer ${config.key}`;

    const startedAt = performance.now();
    const response = await request({
      method: "POST",
      url: config.endpoint,
      headers,
      data: JSON.stringify(body),
      timeout: 180000,
    });
    if (response.status < 200 || response.status >= 300) {
      const detail = getAiErrorDetail(response, config.label);
      throw new Error(
        `${config.label} 返回 HTTP ${response.status}${detail ? `：${detail}` : ""}`
      );
    }

    let data;
    try {
      data = JSON.parse(response.responseText);
    } catch {
      throw new Error(`${config.label} 返回内容不是有效 JSON`);
    }
    const answer = extractAiResponseText(data);
    if (!answer) {
      throw new Error(`${config.label} 返回成功，但没有可提取的答案文本`);
    }
    return {
      answer,
      elapsed: ((performance.now() - startedAt) / 1000).toFixed(1),
    };
  }

  async function queryWithAi(question, text) {
    const config = getAiConfigFromForm();
    const configError = getAiConfigError(config);
    if (configError) {
      return {
        ok: false,
        status: "error",
        answer: "",
        message: `AI 接口未配置完整：${configError}`,
        tag: "AI 未配置",
        elapsed: "",
        times: "",
      };
    }
    try {
      const response = await performAiRequest(
        config,
        buildAiSystemPrompt(question),
        buildAiUserPrompt(question, text)
      );
      return {
        ok: true,
        status: "ai",
        source: "ai",
        provider: config.providerKey,
        answer: response.answer,
        message: "",
        tag: `AI 解答 · ${config.label}`,
        elapsed: response.elapsed,
        times: "",
      };
    } catch (error) {
      return {
        ok: false,
        status: "error",
        source: "ai",
        provider: config.providerKey,
        answer: "",
        message: error instanceof Error ? error.message : String(error),
        tag: "AI 请求失败",
        elapsed: "",
        times: "",
      };
    }
  }

  async function queryOneWithFallback(token, question, text) {
    let bankResult;
    if (!token) {
      bankResult = {
        ok: false,
        status: "not_found",
        answer: "",
        message: "未配置言溪题库 Token",
        tag: "未查询题库",
        elapsed: "",
        times: "",
      };
    } else {
      try {
        bankResult = await queryOne(token, question, text);
      } catch (error) {
        bankResult = {
          ok: false,
          status: "error",
          answer: "",
          message: error instanceof Error ? error.message : String(error),
          tag: "题库请求失败",
          elapsed: "",
          times: "",
        };
      }
    }
    if (bankResult.ok || !aiFallbackCheckbox.checked) return bankResult;

    const aiResult = await queryWithAi(question, text);
    if (aiResult.ok) {
      aiResult.bankMessage = bankResult.message || "";
      return aiResult;
    }
    return {
      ...aiResult,
      message: bankResult.message
        ? `${bankResult.message}；AI 回退失败：${aiResult.message}`
        : `AI 回退失败：${aiResult.message}`,
    };
  }

  function normalizeActionText(element) {
    return String(element?.innerText || element?.textContent || element?.value || "")
      .replace(/[\u200b-\u200d\ufeff]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function isUsableActionElement(element) {
    if (!(element instanceof Element) || !element.isConnected) return false;
    if (isOwnPanelNode(element)) return false;
    if (
      element.disabled ||
      element.getAttribute("aria-disabled") === "true" ||
      element.classList.contains("disabled")
    ) {
      return false;
    }
    return isVisible(element);
  }

  function findActionElements(labels) {
    const expected = new Set(labels.map((label) => label.toLowerCase()));
    // PTA 的 pc-button 组件实际渲染为可点击 div，并非原生 button。
    return Array.from(
      document.querySelectorAll(
        'button,[role="button"],a[href],input[type="button"],input[type="submit"],[class~="pc-button"]'
      )
    ).filter((element) => {
      if (!isUsableActionElement(element)) return false;
      const text = normalizeActionText(element);
      return expected.has(text);
    });
  }

  function findSubmitButtons() {
    const explicit = findActionElements(SUBMIT_LABELS);
    if (explicit.length) return explicit;
    // 同一页多道选择题使用唯一的全局“保存”按钮批量提交。
    return findActionElements(["保存", "save"]);
  }

  function findNextProblemButton() {
    return (
      findActionElements(["下一题", "下一題", "next", "next problem"])[0] || null
    );
  }

  function findModalConfirmButton() {
    const preferred = document.querySelector(
      '[data-e2e="confirmModalConfirmBtn"]'
    );
    if (preferred && isUsableActionElement(preferred)) return preferred;
    const modalRoots = Array.from(
      document.querySelectorAll(
        '[role="dialog"],[aria-modal="true"],[class*="modal"],[class*="Modal"]'
      )
    ).filter((element) => isVisible(element) && !isOwnPanelNode(element));
    for (const root of modalRoots) {
      const button = Array.from(
        root.querySelectorAll('button,[role="button"],[class~="pc-button"]')
      ).find((candidate) => {
        if (!isUsableActionElement(candidate)) return false;
        const text = normalizeActionText(candidate);
        return ["确认", "确定", "confirm", "ok"].includes(text);
      });
      if (button) return button;
    }
    return null;
  }

  async function waitAndClickSubmitConfirmation(timeout = 3000) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      const button = findModalConfirmButton();
      if (button) {
        button.click();
        return true;
      }
      await wait(100);
    }
    return false;
  }

  function getDomSubmissionSnapshot() {
    const dialogs = Array.from(
      document.querySelectorAll(
        '[role="dialog"],[aria-modal="true"],[class*="modal"],[class*="Modal"]'
      )
    )
      .filter((element) => isVisible(element) && !isOwnPanelNode(element))
      .map((element) => element.innerText || "")
      .join("\n")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1200);
    const bodyText = (document.body?.innerText || "").replace(/\s+/g, " ");
    return {
      dialogText: dialogs,
      hasLastSubmissionLink: bodyText.includes("查看上次提交"),
    };
  }

  function currentSnapshotConfirmsSubmission(previousSnapshot) {
    const current = getDomSubmissionSnapshot();
    const lastLinkAppeared =
      !previousSnapshot.hasLastSubmissionLink && current.hasLastSubmissionLink;
    if (lastLinkAppeared) return true;

    // 打开“确认提交”弹窗、答案校验失败或提示错误都不是提交成功。
    // 只有确认后出现明确的已提交/评测状态才可作为网络监听缺席时的后备证据。
    if (!current.dialogText || current.dialogText === previousSnapshot.dialogText) {
      return false;
    }
    if (
      /(?:失败|错误|不能为空|请先|未登录|登录已过期|无权限|无效|超时|异常|重试|not\s+allowed|failed|invalid|unauthorized)/i.test(
        current.dialogText
      )
    ) {
      return false;
    }
    return /(?:答案已提交|提交成功|提交已接收|正在评测|评测中|判题中|等待评测|已受理|submission\s+(?:accepted|received|submitted)|judging|pending|accepted)/i.test(
      current.dialogText
    );
  }

  async function waitForDomSubmissionConfirmation(snapshot, timeout = 5000) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      if (currentSnapshotConfirmsSubmission(snapshot)) return true;
      await wait(120);
    }
    return false;
  }

  function postSubmitDelayMilliseconds() {
    // 预留页面收起提交详情与题目标识轮询的少量开销，确保实际跳题仍落在 1–2 秒窗口内。
    return 1000 + Math.floor(Math.random() * 601);
  }

  async function waitForSubmitButtons(timeout = 5000) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      const buttons = findSubmitButtons();
      if (buttons.length) return buttons;
      await wait(100);
    }
    return [];
  }

  async function submitAndConfirmCurrentPage(submitButtonOverride = null) {
    const buttons = submitButtonOverride
      ? [submitButtonOverride]
      : await waitForSubmitButtons();
    if (!buttons.length) {
      return {
        ok: false,
        error:
          "未找到可见且可用的“提交本题作答 / 保存”按钮，未执行自动提交",
      };
    }
    if (buttons.length > 1) {
      return {
        ok: false,
        error: `当前页面出现 ${buttons.length} 个提交按钮；为避免误提交，请切到单题模式后重试`,
      };
    }

    const submitButton = buttons[0];
    const networkBaseline = ptaNetworkMonitor.snapshot();
    const domSnapshot = getDomSubmissionSnapshot();
    submitButton.click();

    let confirmationHandled = false;
    let networkAck = null;
    let domConfirmed = false;
    const submitDeadline = performance.now() + 25000;
    while (performance.now() < submitDeadline) {
      if (!confirmationHandled) {
        const confirmButton = findModalConfirmButton();
        if (confirmButton) {
          confirmButton.click();
          confirmationHandled = true;
        }
      }
      networkAck = ptaNetworkMonitor.getSubmissionResultSince(networkBaseline);
      if (networkAck) break;
      if (currentSnapshotConfirmsSubmission(domSnapshot)) {
        domConfirmed = true;
        break;
      }
      await wait(80);
    }

    if (networkAck && !networkAck.ok) {
      return {
        ok: false,
        error: `${networkAck.error}；已停止自动跳题`,
      };
    }
    if (!networkAck?.ok && !domConfirmed) {
      domConfirmed = await waitForDomSubmissionConfirmation(domSnapshot, 4500);
    }
    if (!networkAck?.ok && !domConfirmed) {
      return {
        ok: false,
        error:
          "未检测到 PTA 提交接口的成功响应，且页面未出现提交成功/评测详情；已停止自动跳题",
      };
    }

    const delayMs = postSubmitDelayMilliseconds();
    setStatus(
      `后台已接收提交${networkAck?.ok ? `（HTTP ${networkAck.status}）` : "（页面已确认）"}，等待 ${delayMs} 毫秒同步作答状态…`,
      "loading"
    );
    await wait(delayMs);
    return {
      ok: true,
      verifiedBy: networkAck?.ok ? "pta-api" : "page-state",
      status: networkAck?.status || 0,
      delayMs,
    };
  }

  function currentProblemIdentity() {
    try {
      const url = new URL(location.href);
      return (
        url.searchParams.get("problemSetProblemId") ||
        `${url.pathname}${url.search}`
      );
    } catch {
      return location.href;
    }
  }

  async function waitForExtractedQuestions(timeout = 12000, excludedIds = null) {
    const excluded = new Set(
      excludedIds instanceof Set ? excludedIds : excludedIds || []
    );
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      const extracted = extractProblems();
      const hasFreshQuestion =
        extracted.length > 0 &&
        (!excluded.size || extracted.some((question) => !excluded.has(question.id)));
      if (hasFreshQuestion) {
        loadQuestionFromPage(true, true);
        if (
          extractedQuestions.length &&
          (!excluded.size ||
            extractedQuestions.some((question) => !excluded.has(question.id)))
        ) {
          return true;
        }
      }
      await wait(200);
    }
    return false;
  }

  async function waitForNextProblemButton(timeout = 1200) {
    const deadline = performance.now() + timeout;
    while (performance.now() < deadline) {
      const button = findNextProblemButton();
      if (button) return button;
      await wait(100);
    }
    return null;
  }

  async function closePtaViewModals() {
    const modals = Array.from(document.querySelectorAll(".pc-modal")).filter(
      (modal) => isVisible(modal) && !isOwnPanelNode(modal)
    );
    if (!modals.length) return;

    for (const modal of modals) {
      const closeButton =
        modal.querySelector(
          '[data-e2e$="Close"],button[aria-label*="关闭"],button[aria-label*="Close"],button[title*="关闭"],button[title*="Close"]'
        ) ||
        modal.querySelector(".pc-modal-container > div:first-child button");
      if (closeButton && isUsableActionElement(closeButton)) {
        closeButton.click();
        continue;
      }
      modal.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          bubbles: true,
          cancelable: true,
        })
      );
    }
    await wait(80);
  }

  async function advanceToNextProblem() {
    await closePtaViewModals();
    const nextButton = await waitForNextProblemButton();
    if (!nextButton) {
      return {
        ok: false,
        reason: "no-next",
        message: "未找到可用的“下一题”按钮，已停在当前页",
      };
    }

    const previousIdentity = currentProblemIdentity();
    const previousHref = location.href;
    const previousTitle = document.title;
    const previousQuestionIds = new Set(
      extractProblems().map((question) => question.id)
    );
    allowConfirmedSubmitNavigation = true;
    try {
      nextButton.click();

      const deadline = performance.now() + 12000;
      while (performance.now() < deadline) {
        const currentQuestions = extractProblems();
        const visibleQuestionChanged =
          currentQuestions.length > 0 &&
          currentQuestions.some(
            (question) => !previousQuestionIds.has(question.id)
          );
        const changed =
          currentProblemIdentity() !== previousIdentity ||
          location.href !== previousHref ||
          (document.title && document.title !== previousTitle) ||
          visibleQuestionChanged;
        if (changed) {
          const ready = await waitForExtractedQuestions(
            10000,
            previousQuestionIds
          );
          if (!ready) {
            return {
              ok: false,
              reason: "content-timeout",
              message: "已点击下一题，但新题在 10 秒内未完成识别",
            };
          }
          return {
            ok: true,
            identity: currentProblemIdentity(),
            questionId: activeQuestionId,
          };
        }
        await wait(160);
      }
      return {
        ok: false,
        reason: "not-switched",
        message: "已点击下一题，但未检测到题目标识或地址发生变化",
      };
    } finally {
      allowConfirmedSubmitNavigation = false;
    }
  }

  async function queryOne(token, question, text) {
    const startedAt = performance.now();
    const sameAsExtracted = Boolean(question && text === question.text);
    const payload = {
      token,
      title:
        sameAsExtracted && question.stem
          ? question.stem
          : text,
      type: question?.type || "unknown",
      v: "2",
    };
    if (
      sameAsExtracted &&
      question.kind === "choice" &&
      question.optionsText
    ) {
      payload.options = question.optionsText;
    }

    const response = await request({
      method: "POST",
      url: API_URL,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      data: JSON.stringify(payload),
      timeout: 120000,
    });

    const result = parseResponse(response);
    const data = result?.data || {};
    const elapsed = ((performance.now() - startedAt) / 1000).toFixed(1);
    const answerText = encodeAnswer(data.answer ?? data.results).trim();
    const hasTimes =
      data.times !== undefined &&
      data.times !== null &&
      data.times !== "" &&
      Number.isFinite(Number(data.times));
    const times = hasTimes ? `剩余 ${data.times} 次` : "";

    if (result?.code === 1 && answerText) {
      return {
        ok: true,
        status: "matched",
        answer: answerText,
        message: "",
        tag: data.ai === true ? "AI 生成参考" : "题库检索参考",
        elapsed,
        times,
      };
    }

    return {
      ok: false,
      status: answerText ? "service" : "not_found",
      answer: answerText,
      message: encodeAnswer(result?.message).trim() || "题库未返回可用答案",
      tag: answerText ? "服务提示" : "未找到答案",
      elapsed,
      times,
    };
  }

  function renderResults() {
    answerList.replaceChildren();
    answerSummary.replaceChildren();
    const fragment = document.createDocumentFragment();

    for (const result of displayedResults) {
      const warning =
        !result.ok &&
        (result.status === "service" || result.status === "not_found");
      const item = document.createElement("section");
      item.className = `answer-item${
        result.ok ? "" : warning ? " warn" : " failed"
      }`;
      if (result.id) item.dataset.questionId = result.id;
      item.dataset.status =
        result.status || (result.ok ? "matched" : "error");

      const header = document.createElement("div");
      header.className = "answer-item-head";
      const title = document.createElement("span");
      title.className = "answer-item-title";
      title.textContent = result.title || "当前题目";
      const tag = document.createElement("span");
      const fillSuffix = result.fill
        ? result.fill.ok
          ? " · 已自动填充"
          : " · 未自动填充"
        : "";
      const submitSuffix = result.submit
        ? result.submit.ok
          ? " · 已提交"
          : " · 未提交"
        : "";
      tag.className = `answer-item-tag${
        result.fill ? (result.fill.ok ? " fill-ok" : " fill-warn") : ""
      }${
        result.submit ? (result.submit.ok ? " fill-ok" : " fill-warn") : ""
      }`;
      tag.textContent =
        `${result.tag || (result.ok ? "找到答案" : "未找到答案")}${fillSuffix}${submitSuffix}`;
      if (result.fill && !result.fill.ok) {
        tag.title = result.fill.message || "未自动填充";
      } else if (result.submit && !result.submit.ok) {
        tag.title = result.submit.error || "未自动提交";
      }
      header.append(title, tag);

      const text = document.createElement("pre");
      text.className = "answer-text";
      const parts = [];
      if (result.ok) {
        if (result.answer) parts.push(result.answer);
      } else {
        if (result.status === "service" && result.answer) {
          parts.push(result.answer);
        }
        if (result.message) parts.push(result.message);
      }
      if (result.fill && !result.fill.ok) {
        parts.push(`未自动填充：${result.fill.message}`);
      }
      if (result.submit && !result.submit.ok) {
        parts.push(`未自动提交：${result.submit.error}`);
      }
      text.textContent = parts.join("\n\n") || "本次查询没有返回可用内容。";
      item.append(header, text);
      fragment.appendChild(item);
    }

    answerList.appendChild(fragment);
    answerCard.hidden = displayedResults.length === 0;

    const matchedResults = displayedResults.filter(
      (result) => result.ok && result.answer
    );
    const requestedTotal = Math.max(activeBatchTotal, displayedResults.length);
    const multiple =
      busyMode === "batch" || requestedTotal > 1 || displayedResults.length > 1;
    const filledCount = displayedResults.filter((result) => result.fill?.ok).length;
    const fillFailedCount = displayedResults.filter(
      (result) => result.ok && result.answer && result.fill && !result.fill.ok
    ).length;
    const pendingFillCount = Math.max(
      0,
      matchedResults.length - filledCount - fillFailedCount
    );
    const notFoundCount = displayedResults.filter(
      (result) => !result.ok && result.status === "not_found"
    ).length;
    const serviceCount = displayedResults.filter(
      (result) => !result.ok && result.status === "service"
    ).length;
    const errorCount = displayedResults.filter(
      (result) =>
        !result.ok &&
        result.status !== "not_found" &&
        result.status !== "service"
    ).length;

    lastAnswer = matchedResults
      .map((result) =>
        multiple
          ? `【${result.title || "当前题目"}】\n${result.answer}`
          : result.answer
      )
      .join("\n\n");

    if (multiple) {
      const addChip = (text, type = "") => {
        const chip = document.createElement("span");
        chip.className = `summary-chip${type ? ` ${type}` : ""}`;
        chip.textContent = text;
        answerSummary.appendChild(chip);
      };
      answerSummary.hidden = false;
      addChip(
        `已处理 ${displayedResults.length}/${requestedTotal}`,
        displayedResults.length < requestedTotal ? "pending" : ""
      );
      addChip(`找到答案 ${matchedResults.length}`, "ok");
      if (filledCount) addChip(`已填充 ${filledCount}`, "fill");
      if (fillFailedCount) addChip(`未填充 ${fillFailedCount}`, "warn");
      if (pendingFillCount) addChip(`待填充 ${pendingFillCount}`, "pending");
      if (notFoundCount) addChip(`未找到 ${notFoundCount}`, "warn");
      if (serviceCount) addChip(`服务提示 ${serviceCount}`, "warn");
      if (errorCount) addChip(`请求失败/跳过 ${errorCount}`, "error");
      if (busyMode === "batch" && displayedResults.length < requestedTotal) {
        addChip(`等待查询 ${requestedTotal - displayedResults.length}`, "pending");
      }

      answerHeading.textContent =
        busyMode === "batch"
          ? `批量查询进度（${displayedResults.length}/${requestedTotal}）`
          : `批量参考内容（${displayedResults.length}/${requestedTotal}）`;
      answerKind.textContent = `找到 ${matchedResults.length} 道`;
      copyButton.textContent = `复制有效参考（${matchedResults.length}）`;
    } else {
      answerSummary.hidden = true;
      const onlyResult = displayedResults[0];
      answerHeading.textContent = "参考内容";
      answerKind.textContent = onlyResult?.ok
        ? onlyResult.tag
        : onlyResult?.status === "not_found"
          ? "未找到答案"
          : onlyResult?.tag || "";
      copyButton.textContent = "复制参考内容";
    }
    refreshActionState();
  }

  async function askBank() {
    if (busyMode) return;
    saveToken();
    persistAiProfile();
    const token = tokenInput.value;
    const question = questionInput.value.trim();
    const aiConfig = getAiConfigFromForm();
    const aiReady =
      aiFallbackCheckbox.checked && !getAiConfigError(aiConfig);

    if (!token && !aiReady) {
      setStatus(
        "请填写言溪题库 Token，或将 AI 回退接口配置完整后重试。",
        "error"
      );
      if (aiFallbackCheckbox.checked) aiEndpointInput.focus();
      else tokenInput.focus();
      return;
    }
    if (!question) {
      setStatus("题目为空。请读取 PTA 题目，或手动粘贴需要参考的题干。", "error");
      questionInput.focus();
      return;
    }
    if (questionInput.value.length > 20000) {
      setStatus("题干超过 20000 字，接口可能拒绝。请删去与解题无关的内容后重试。", "error");
      questionInput.focus();
      return;
    }

    primeCompletionSound();
    rememberActiveDraft();
    const activeQuestion =
      extractedQuestions.find((item) => item.id === activeQuestionId) || null;
    const title = activeQuestion?.title || "当前题目";
    const questionId = activeQuestion?.id || "";

    clearAnswer();
    busyMode = "single";
    renderQuestionList();
    setQuestionState(questionId, "查询中", "loading");
    setStatus(
      `正在查询“${title}”；题库未命中时会按配置自动转给 AI，通常需要几秒到几十秒。`,
      "loading"
    );

    try {
      let result;
      try {
        result = await queryOneWithFallback(token, activeQuestion, question);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result = {
          ok: false,
          status: "error",
          answer: "",
          message,
          tag: "请求失败",
          elapsed: "",
          times: "",
        };
      }

      result.id = questionId;
      result.title = title;
      if (result.ok && autoFillCheckbox.checked && activeQuestion) {
        result.fill = fillQuestionOnPage(activeQuestion, result.answer);
      }
      displayedResults = [result];
      renderResults();

      if (result.ok) {
        const fillFailed = result.fill && !result.fill.ok;
        const fillNote = result.fill
          ? fillFailed
            ? `自动填充未完成：${result.fill.message}。`
            : `${result.fill.message}。`
          : "内容仅供参考，请自行验证。";
        const sourceNote =
          result.source === "ai" && result.bankMessage
            ? `题库未命中（${result.bankMessage}），已转 AI。`
            : "";
        setQuestionState(
          questionId,
          result.fill?.ok
            ? "已填充"
            : result.fill
              ? "未填充"
              : "待填充",
          fillFailed ? "warn" : "ok"
        );
        let terminalStatus = `查询完成${result.tag ? `（${result.tag}）` : ""}，用时 ${result.elapsed} 秒${result.times ? `，${result.times}` : ""}。${sourceNote}${fillNote}`;
        let terminalType = fillFailed ? "error" : "ok";

        if (fillFailed) {
          terminalStatus = `查询成功，但自动填充失败：${result.fill.message}。未继续自动提交。`;
          terminalType = "error";
        } else if (autoSubmitCheckbox.checked) {
          if (!autoFillCheckbox.checked || !result.fill?.ok) {
            result.submit = {
              ok: false,
              error: "自动提交需要先成功填充到页面，请开启“查询成功后自动填充”",
            };
            terminalStatus = result.submit.error;
            terminalType = "error";
          } else {
            setQuestionState(questionId, "提交中", "loading");
            setStatus(`“${title}”已填充，正在点击提交并等待后台确认…`, "loading");
            result.submit = await submitAndConfirmCurrentPage();
            if (!result.submit.ok) {
              setQuestionState(questionId, "提交失败", "error");
              terminalStatus = `自动提交未完成：${result.submit.error}`;
              terminalType = "error";
              renderResults();
            } else {
              setQuestionState(questionId, "已提交", "ok");
              renderResults();
              terminalStatus = `自动提交成功；后台确认后等待 ${result.submit.delayMs} 毫秒，作答状态已同步。`;
              terminalType = "ok";
              if (autoNextCheckbox.checked) {
                setStatus("提交已确认，正在切换到下一题…", "loading");
                result.navigation = await advanceToNextProblem();
                renderResults();
                if (result.navigation.ok) {
                  terminalStatus = `自动提交成功；后台确认后等待 ${result.submit.delayMs} 毫秒，已切换到下一题。`;
                  terminalType = "ok";
                } else if (result.navigation.reason === "no-next") {
                  terminalStatus = `自动提交成功；后台确认后等待 ${result.submit.delayMs} 毫秒。当前已是最后一题，未找到下一题按钮。`;
                  terminalType = "ok";
                } else {
                  terminalStatus = `答案已提交并确认，但自动跳题失败：${result.navigation.message}`;
                  terminalType = "error";
                }
              }
            }
          }
        }
        setStatus(terminalStatus, terminalType);
      } else {
        setQuestionState(
          questionId,
          result.status === "not_found"
            ? "未找到"
            : result.status === "service"
              ? "有提示"
              : "失败",
          result.status === "error" ? "error" : "warn"
        );
        const suffix = result.times ? `（${result.times}）` : "";
        if (result.status === "error") {
          setStatus(
            `查询失败：${result.message}。请检查网络、题库 Token 与 AI 接口配置。`,
            "error"
          );
        } else {
          setStatus(`未得到参考内容：${result.message}${suffix}`, "error");
        }
      }
    } finally {
      busyMode = "";
      renderQuestionList();
      refreshActionState();
      playCompletionSound();
    }
  }

  function wait(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  async function askSelected() {
    if (busyMode === "batch" || busyMode === "auto") {
      batchCancelRequested = true;
      refreshActionState();
      return;
    }
    if (busyMode) return;

    saveToken();
    persistAiProfile();
    const token = tokenInput.value;
    const aiConfig = getAiConfigFromForm();
    const aiReady =
      aiFallbackCheckbox.checked && !getAiConfigError(aiConfig);
    if (!token && !aiReady) {
      setStatus(
        "请填写言溪题库 Token，或将 AI 回退接口配置完整后重试。",
        "error"
      );
      if (aiFallbackCheckbox.checked) aiEndpointInput.focus();
      else tokenInput.focus();
      return;
    }

    rememberActiveDraft();
    const queue = extractedQuestions
      .filter((question) => selectedQuestionIds.has(question.id))
      .map((question) => ({
        question,
        text: getQuestionDraft(question).trim(),
        rawLength: getQuestionDraft(question).length,
      }));
    if (!queue.length) {
      setStatus("请至少勾选一道要查询的题目。", "error");
      return;
    }

    primeCompletionSound();
    clearAnswer();
    busyMode = "batch";
    batchCancelRequested = false;
    const shouldAutofill = autoFillCheckbox.checked;
    activeBatchTotal = queue.length;
    renderQuestionList();

    let completed = 0;
    let succeeded = 0;
    let failed = 0;
    let filled = 0;
    let fillSkipped = 0;

    try {
      for (let index = 0; index < queue.length; index += 1) {
        if (batchCancelRequested) break;
        const { question, text, rawLength } = queue[index];
        setQuestionState(question.id, "查询中", "loading");
        setStatus(
          `正在处理 ${index + 1}/${queue.length}：${question.title}（题库未命中会自动转 AI）…`,
          "loading"
        );

        let result;
        if (!text) {
          result = {
            ok: false,
            status: "skipped",
            answer: "",
            message: "题目为空，已跳过。",
            tag: "已跳过",
            elapsed: "",
            times: "",
          };
        } else if (rawLength > 20000) {
          result = {
            ok: false,
            status: "skipped",
            answer: "",
            message: "题干超过 20000 字，已跳过。",
            tag: "已跳过",
            elapsed: "",
            times: "",
          };
        } else {
          try {
            result = await queryOneWithFallback(token, question, text);
          } catch (error) {
            result = {
              ok: false,
              status: "error",
              answer: "",
              message: error instanceof Error ? error.message : String(error),
              tag: "请求失败",
              elapsed: "",
              times: "",
            };
          }
        }

        result.id = question.id;
        result.title = question.title;
        if (result.ok && shouldAutofill) {
          result.fill = fillQuestionOnPage(question, result.answer);
          if (result.fill.ok) filled += 1;
          else fillSkipped += 1;
        }
        displayedResults.push(result);
        completed += 1;
        renderResults();

        if (result.ok) {
          succeeded += 1;
          setQuestionState(
            question.id,
            result.fill?.ok ? "已填充" : result.fill ? "未填充" : "待填充",
            result.fill?.ok ? "ok" : result.fill ? "warn" : "ok"
          );
        } else {
          failed += 1;
          setQuestionState(
            question.id,
            result.status === "not_found"
              ? "未找到"
              : result.status === "service"
                ? "有提示"
                : "失败",
            result.status === "error" || result.status === "skipped"
              ? "error"
              : "warn"
          );
        }

        if (
          index < queue.length - 1 &&
          !batchCancelRequested
        ) {
          await wait(250);
        }
      }

      const stoppedEarly = batchCancelRequested && completed < queue.length;
      const fillSummary = shouldAutofill
        ? `已自动填充 ${filled} 道${
            fillSkipped ? `，${fillSkipped} 道有答案但未自动填充` : ""
          }。`
        : succeeded
          ? `自动填充开关已关闭，${succeeded} 道答案待手动填充。`
          : "";
      if (stoppedEarly) {
        setStatus(
          `已停止批量查询：完成 ${completed}/${queue.length} 道，成功 ${succeeded} 道，失败或跳过 ${failed} 道。${fillSummary}`,
          succeeded > 0 ? "ok" : "info"
        );
      } else if (failed > 0) {
        setStatus(
          `批量查询完成：成功 ${succeeded} 道，失败或未匹配 ${failed} 道。${fillSummary}可展开上方各项查看详情。`,
          "error"
        );
      } else {
        let finalNote = "请逐项核对后再提交。";
        let finalType = shouldAutofill && fillSkipped ? "error" : "ok";
        if (autoSubmitCheckbox.checked) {
          if (!shouldAutofill || filled !== queue.length) {
            finalNote =
              "自动提交已开启，但并非所有题都已成功填充，未执行自动提交。";
            finalType = "error";
          } else {
            setStatus("全部答案已填充，正在提交并等待后台确认…", "loading");
            const submit = await submitAndConfirmCurrentPage();
            if (!submit.ok) {
              finalNote = `自动提交未完成：${submit.error}`;
              finalType = "error";
            } else {
              finalNote = `自动提交成功；后台确认后等待 ${submit.delayMs} 毫秒，作答状态已同步。`;
              finalType = "ok";
              if (autoNextCheckbox.checked) {
                const navigation = await advanceToNextProblem();
                if (navigation.ok) {
                  finalNote = `自动提交成功；后台确认后等待 ${submit.delayMs} 毫秒，已切换到下一题。`;
                } else if (navigation.reason === "no-next") {
                  finalNote = `自动提交成功；后台确认后等待 ${submit.delayMs} 毫秒。未找到下一题，流程结束。`;
                } else {
                  finalNote = `答案已提交并确认，但自动跳题失败：${navigation.message}`;
                  finalType = "error";
                }
              }
            }
          }
        }
        setStatus(
          `批量任务完成：已获取全部 ${succeeded} 道题的参考内容。${fillSummary}${finalNote}`,
          finalType
        );
      }
    } finally {
      busyMode = "";
      batchCancelRequested = false;
      if (displayedResults.length) renderResults();
      renderQuestionList();
      refreshActionState();
      playCompletionSound();
    }
  }

  function getGroupedChoiceSaveLayout() {
    const choiceQuestions = extractedQuestions.filter(
      (question) =>
        question.kind === "choice" &&
        question.element?.isConnected &&
        isVisible(question.element)
    );
    if (choiceQuestions.length < 2) return null;
    const submitButtons = findSubmitButtons();
    if (
      submitButtons.length !== 1 ||
      !["保存", "save"].includes(normalizeActionText(submitButtons[0]))
    ) {
      return null;
    }
    return {
      saveButton: submitButtons[0],
      questions: choiceQuestions,
    };
  }

  function choiceQuestionHasSelection(question) {
    return getChoiceOptionEntries(question).some((entry) => entry.input.checked);
  }

  async function runGroupedChoiceSaveTask(token, layout) {
    const unanswered = layout.questions.filter(
      (question) => !choiceQuestionHasSelection(question)
    );
    if (!unanswered.length) {
      return {
        message: "本页选择题均已有选择，无需重复填充或保存。",
        stopType: "info",
      };
    }

    const queue = unanswered.slice(0, 300);
    const completed = [];
    displayedResults = [];
    renderResults();

    for (let index = 0; index < queue.length; index += 1) {
      if (batchCancelRequested) {
        return {
          message: `已停止自动答题：已填充 ${completed.length} 道，但尚未点击全局保存，本次未提交。`,
          stopType: "info",
        };
      }

      const question = queue[index];
      const rawText = getQuestionDraft(question);
      const text = rawText.trim();
      if (!text) {
        setQuestionState(question.id, "题目为空", "error");
        return {
          message: `自动答题停止：“${question.title}”题干为空，未点击全局保存。`,
          stopType: "error",
        };
      }
      if (rawText.length > 20000) {
        setQuestionState(question.id, "题干过长", "error");
        return {
          message: `自动答题停止：“${question.title}”超过 20000 字，未点击全局保存。`,
          stopType: "error",
        };
      }

      setQuestionState(question.id, "查询/AI中", "loading");
      setStatus(
        `同页选择题 ${index + 1}/${queue.length}：正在查询“${question.title}”（题库未命中会自动转 AI）…`,
        "loading"
      );
      const result = await queryOneWithFallback(token, question, text);
      result.id = question.id;
      result.title = question.title;
      displayedResults.push(result);
      renderResults();

      if (!result.ok) {
        setQuestionState(question.id, "无可用答案", "error");
        return {
          message: `自动答题停止：“${question.title}”未获得可用答案（${result.message}），未点击全局保存。`,
          stopType: "error",
        };
      }

      result.fill = fillQuestionOnPage(question, result.answer);
      renderResults();
      if (!result.fill.ok) {
        setQuestionState(question.id, "填充失败", "error");
        return {
          message: `自动答题停止：“${question.title}”答案填充失败（${result.fill.message}），未点击全局保存。`,
          stopType: "error",
        };
      }

      completed.push(result);
      setQuestionState(question.id, "已填充", "ok");
      if (index < queue.length - 1) await wait(180);
    }

    if (batchCancelRequested) {
      return {
        message: `已停止自动答题：已填充 ${completed.length} 道，但尚未点击全局保存，本次未提交。`,
        stopType: "info",
      };
    }

    setStatus(
      `已填充 ${completed.length} 道选择题，正在点击全局“保存”并等待后台确认…`,
      "loading"
    );
    const submit = await submitAndConfirmCurrentPage(layout.saveButton);
    for (const result of completed) result.submit = submit;
    renderResults();
    if (!submit.ok) {
      for (const result of completed) {
        setQuestionState(result.id, "提交失败", "error");
      }
      return {
        message: `自动答题停止：全局保存未完成（${submit.error}）。`,
        stopType: "error",
      };
    }

    for (const result of completed) {
      setQuestionState(result.id, "已提交", "ok");
    }
    const remaining = unanswered.length - queue.length;
    return {
      message: `自动答题完成：本页共填充并保存 ${completed.length} 道题，后台已确认${
        remaining > 0 ? `；仍有 ${remaining} 道未处理，请再次运行` : ""
      }。`,
      stopType: "ok",
    };
  }

  async function runAutoTask() {
    if (busyMode === "auto") {
      batchCancelRequested = true;
      refreshActionState();
      setStatus("已请求停止：将等当前题的提交确认和 1–2 秒同步等待完成后停止。", "info");
      return;
    }
    if (busyMode) return;
    if (!autoSubmitCheckbox.checked || !autoNextCheckbox.checked) {
      setStatus(
        "连续自动答题需要同时开启“自动提交”和“提交后自动下一题”。",
        "error"
      );
      return;
    }

    saveToken();
    persistAiProfile();
    const token = tokenInput.value;
    const aiConfig = getAiConfigFromForm();
    const aiReady =
      aiFallbackCheckbox.checked && !getAiConfigError(aiConfig);
    if (!token && !aiReady) {
      setStatus(
        "自动答题需要可用的题库 Token，或完整配置 AI 回退接口。",
        "error"
      );
      return;
    }

    const currentProblems = extractProblems();
    if (!currentProblems.length) {
      await waitForExtractedQuestions(3000);
    } else {
      loadQuestionFromPage(true, true);
    }
    if (
      !extractedQuestions.length ||
      !extractedQuestions.some(
        (question) => question.element?.isConnected && isVisible(question.element)
      )
    ) {
      setStatus(
        "当前页面未识别到题目，不能启动平台提交/跳题流程。请先等待题目加载或点击“重新读取”。",
        "error"
      );
      return;
    }

    primeCompletionSound();
    rememberActiveDraft();
    busyMode = "auto";
    batchCancelRequested = false;
    activeBatchTotal = 0;
    renderQuestionList();

    let submittedCount = 0;
    let stopType = "info";
    let finalMessage = "自动答题已停止。";
    const maxQuestions = 100;

    try {
      const groupedChoiceLayout = getGroupedChoiceSaveLayout();
      if (groupedChoiceLayout) {
        const outcome = await runGroupedChoiceSaveTask(
          token,
          groupedChoiceLayout
        );
        setStatus(outcome.message, outcome.stopType);
        return;
      }

      for (let round = 0; round < maxQuestions; round += 1) {
        if (batchCancelRequested) {
          finalMessage = `已停止自动答题：本次已提交并确认 ${submittedCount} 道题。`;
          stopType = submittedCount ? "ok" : "info";
          break;
        }

        let question = extractedQuestions.find(
          (item) => item.id === activeQuestionId
        );
        if (!question) {
          question =
            bestVisibleQuestion(extractedQuestions) ||
            extractedQuestions[0] ||
            null;
        }
        if (!question) {
          finalMessage = `自动答题停止：第 ${round + 1} 题未识别到题干。`;
          stopType = "error";
          break;
        }

        const rawText = getQuestionDraft(question);
        const text = rawText.trim();
        if (!text) {
          setQuestionState(question.id, "题目为空", "error");
          finalMessage = `自动答题停止：“${question.title}”题干为空。`;
          stopType = "error";
          break;
        }
        if (rawText.length > 20000) {
          setQuestionState(question.id, "题干过长", "error");
          finalMessage = `自动答题停止：“${question.title}”超过 20000 字。`;
          stopType = "error";
          break;
        }

        setQuestionState(question.id, "查询/AI中", "loading");
        setStatus(
          `自动答题第 ${round + 1} 题：正在查询“${question.title}”（题库未命中会自动转 AI）…`,
          "loading"
        );
        const result = await queryOneWithFallback(token, question, text);
        result.id = question.id;
        result.title = question.title;
        displayedResults = [result];
        renderResults();

        if (!result.ok) {
          setQuestionState(question.id, "无可用答案", "error");
          finalMessage = `自动答题停止：第 ${round + 1} 题未获得可用答案（${result.message}）。`;
          stopType = "error";
          break;
        }

        result.fill = fillQuestionOnPage(question, result.answer);
        renderResults();
        if (!result.fill.ok) {
          setQuestionState(question.id, "填充失败", "error");
          finalMessage = `自动答题停止：答案填充失败（${result.fill.message}）。`;
          stopType = "error";
          break;
        }

        setQuestionState(question.id, "提交中", "loading");
        setStatus(
          `“${question.title}”已由${result.tag || "参考接口"}生成并填充，正在提交并确认后台记录…`,
          "loading"
        );
        result.submit = await submitAndConfirmCurrentPage();
        renderResults();
        if (!result.submit.ok) {
          setQuestionState(question.id, "提交失败", "error");
          finalMessage = `自动答题停止：自动提交未完成（${result.submit.error}）。`;
          stopType = "error";
          break;
        }

        submittedCount += 1;
        setQuestionState(question.id, "已提交", "ok");
        renderResults();
        finalMessage = `自动答题完成：共提交并确认 ${submittedCount} 道题。`;
        stopType = "ok";

        if (batchCancelRequested) {
          finalMessage = `已停止自动答题：当前题已提交并确认，本次共完成 ${submittedCount} 道。`;
          break;
        }

        setStatus(
          `后台已确认第 ${submittedCount} 题并完成 ${result.submit.delayMs} 毫秒等待，正在切换下一题…`,
          "loading"
        );
        const navigation = await advanceToNextProblem();
        if (navigation.ok) {
          renderQuestionList();
          refreshActionState();
          continue;
        }
        if (navigation.reason === "no-next") {
          finalMessage = `自动答题完成：共提交并确认 ${submittedCount} 道题，已到最后一题。`;
          stopType = "ok";
          break;
        }
        finalMessage = `自动答题停止：第 ${submittedCount} 题已提交，但切换下一题失败（${navigation.message}）。`;
        stopType = "error";
        break;
      }

      if (
        submittedCount >= maxQuestions &&
        !batchCancelRequested &&
        stopType === "ok"
      ) {
        finalMessage = `已达到单次自动答题上限 ${maxQuestions} 道，请确认是否需要继续。`;
      }
      setStatus(finalMessage, stopType);
    } catch (error) {
      setStatus(
        `自动答题异常停止：${error instanceof Error ? error.message : String(error)}`,
        "error"
      );
    } finally {
      busyMode = "";
      batchCancelRequested = false;
      renderQuestionList();
      refreshActionState();
      playCompletionSound();
    }
  }

  async function testAiConnection() {
    if (busyMode) return;
    persistAiProfile();
    const config = getAiConfigFromForm();
    const configError = getAiConfigError(config);
    if (configError) {
      setStatus(`AI 接口配置不完整：${configError}`, "error");
      return;
    }
    setStatus(`正在测试 ${config.label} · ${config.model}…`, "loading");
    try {
      const result = await performAiRequest(
        config,
        "你是接口连通性测试助手。只回复 OK，不要输出其他内容。",
        "连通性测试：只回复 OK。"
      );
      const preview = result.answer.replace(/\s+/g, " ").slice(0, 80);
      setStatus(
        `AI 接口测试成功（${config.label} · ${config.model}），用时 ${result.elapsed} 秒，返回：${preview}`,
        "ok"
      );
    } catch (error) {
      setStatus(
        `AI 接口测试失败：${error instanceof Error ? error.message : String(error)}`,
        "error"
      );
    }
  }

  function fillCurrentQuestion() {
    if (busyMode) return;
    const question = extractedQuestions.find(
      (item) => item.id === activeQuestionId
    );
    if (!question) {
      setStatus("请先读取并选中一道页面题目，再执行填充。", "error");
      return;
    }
    const result = displayedResults.find(
      (item) => item.id === question.id && item.answer
    );
    if (!result) {
      setStatus("当前题目还没有可用的参考内容，请先查询。", "error");
      return;
    }

    result.fill = fillQuestionOnPage(question, result.answer);
    renderResults();
    if (result.fill.ok) {
      setQuestionState(question.id, "已填充", "ok");
      setStatus(
        `“${question.title}”${result.fill.message}。请核对后再提交。`,
        "ok"
      );
    } else {
      setQuestionState(question.id, "未填充", "warn");
      setStatus(`自动填充未完成：${result.fill.message}。`, "error");
    }
  }

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  closeButton.addEventListener("click", () => setOpen(false));
  collapseButton.addEventListener("click", () => {
    const collapsed = panel.classList.toggle("collapsed");
    collapseButton.textContent = collapsed ? "+" : "−";
    collapseButton.setAttribute("aria-label", collapsed ? "展开面板" : "折叠面板");
    collapseButton.setAttribute("aria-expanded", String(!collapsed));
    if (!collapsed) requestAnimationFrame(() => placePanel(currentPosition?.x, currentPosition?.y));
  });

  handle.addEventListener("dblclick", (event) => {
    if (event.target.closest("button")) return;
    const position = defaultPosition();
    placePanel(position.x, position.y, true);
  });

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target.closest("button")) return;
    const rect = panel.getBoundingClientRect();
    dragState = {
      pointerId: event.pointerId,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
    };
    handle.setPointerCapture(event.pointerId);
    handle.classList.add("dragging");
    event.preventDefault();
  });

  handle.addEventListener("pointermove", (event) => {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    placePanel(event.clientX - dragState.offsetX, event.clientY - dragState.offsetY);
  });

  function endDrag(event) {
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    dragState = null;
    handle.classList.remove("dragging");
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    if (currentPosition) GM_setValue(STORAGE.position, JSON.stringify(currentPosition));
  }
  handle.addEventListener("pointerup", endDrag);
  handle.addEventListener("pointercancel", endDrag);

  window.addEventListener("resize", () => {
    if (!panel.hidden && currentPosition) placePanel(currentPosition.x, currentPosition.y);
  });

  toggleTokenButton.addEventListener("click", () => {
    const showing = tokenInput.type === "text";
    tokenInput.type = showing ? "password" : "text";
    toggleTokenButton.textContent = showing ? "显示" : "隐藏";
  });

  forgetTokenButton.addEventListener("click", () => {
    tokenInput.value = "";
    tokenInput.type = "password";
    toggleTokenButton.textContent = "显示";
    GM_setValue(STORAGE.token, "");
    setStatus("已清除本机保存的 Token。", "info");
  });
  tokenInput.addEventListener("change", saveToken);

  aiProviderSelect.addEventListener("change", () => {
    persistAiProfile(activeAiProfileKey);
    activeAiProfileKey = currentAiProviderKey();
    GM_setValue(STORAGE.aiProvider, activeAiProfileKey);
    applyAiProfile(activeAiProfileKey);
    setStatus(
      `已切换 AI 接口为 ${getAiConfigFromForm().label}；地址、模型和 Key 按服务商分别保存在本机。`,
      "info"
    );
  });

  for (const input of [aiEndpointInput, aiModelInput, aiKeyInput]) {
    input.addEventListener("change", () => persistAiProfile(activeAiProfileKey));
  }

  toggleAiKeyButton.addEventListener("click", () => {
    const showing = aiKeyInput.type === "text";
    aiKeyInput.type = showing ? "password" : "text";
    toggleAiKeyButton.textContent = showing ? "显示" : "隐藏";
  });

  aiFallbackCheckbox.addEventListener("change", () => {
    GM_setValue(STORAGE.aiFallback, aiFallbackCheckbox.checked);
    setStatus(
      aiFallbackCheckbox.checked
        ? "已开启 AI 回退：言溪题库未命中时会调用当前配置的 AI 接口。"
        : "已关闭 AI 回退：只使用言溪题库。",
      "info"
    );
  });

  testAiButton.addEventListener("click", testAiConnection);

  questionInput.addEventListener("input", () => {
    if (activeQuestionId) {
      questionDrafts.set(activeQuestionId, questionInput.value);
    }
    updateCharCount();
  });
  reloadButton.addEventListener("click", () =>
    loadQuestionFromPage(true, false, activeQuestionId)
  );

  questionList.addEventListener("change", (event) => {
    const checkbox = event.target.closest(".question-check");
    if (!checkbox) return;
    const item = checkbox.closest(".question-item");
    const id = item?.dataset.questionId;
    if (!id) return;
    if (checkbox.checked) selectedQuestionIds.add(id);
    else selectedQuestionIds.delete(id);
    refreshActionState();
  });

  questionList.addEventListener("click", (event) => {
    const openButton = event.target.closest(".question-open");
    if (!openButton || busyMode) return;
    activateQuestion(openButton.dataset.questionId, true);
  });

  selectAllButton.addEventListener("click", () => {
    if (busyMode) return;
    selectedQuestionIds.clear();
    for (const question of extractedQuestions) {
      selectedQuestionIds.add(question.id);
    }
    renderQuestionList();
  });

  selectNoneButton.addEventListener("click", () => {
    if (busyMode) return;
    selectedQuestionIds.clear();
    renderQuestionList();
  });

  selectTailButton.addEventListener("click", () => {
    if (busyMode) return;
    const startIndex = extractedQuestions.findIndex(
      (question) => question.id === activeQuestionId
    );
    if (startIndex < 0) {
      setStatus("请先在题目列表中打开一道题，再点击“从此题到末尾”。", "error");
      return;
    }
    const tail = extractedQuestions.slice(startIndex);
    selectedQuestionIds.clear();
    for (const question of tail) selectedQuestionIds.add(question.id);
    renderQuestionList();
    setStatus(
      startIndex === 0
        ? `已选择“${tail[0].title}”到末尾，共 ${tail.length} 道题。`
        : `已选择“${tail[0].title}”到末尾，共 ${tail.length} 道题；前面的 ${startIndex} 道题已取消勾选，不会再次查询。`,
      "ok"
    );
  });

  askButton.addEventListener("click", askBank);
  askAllButton.addEventListener("click", askSelected);
  autoRunButton.addEventListener("click", runAutoTask);
  autoFillCheckbox.addEventListener("change", () => {
    GM_setValue(STORAGE.autofill, autoFillCheckbox.checked);
    setStatus(
      autoFillCheckbox.checked
        ? "已开启：查询成功后会尝试把参考内容填充到页面。"
        : "已关闭自动填充：仍可查询后点击“填充当前题”。",
      "info"
    );
  });
  autoSubmitCheckbox.addEventListener("change", () => {
    GM_setValue(STORAGE.autoSubmit, autoSubmitCheckbox.checked);
    refreshActionState();
    setStatus(
      autoSubmitCheckbox.checked
        ? "已开启自动提交：点击答题后会先填充，再点击平台提交并确认后台响应。"
        : "已关闭自动提交：只查询和填充，不操作平台提交。",
      autoSubmitCheckbox.checked ? "ok" : "info"
    );
  });
  autoNextCheckbox.addEventListener("change", () => {
    GM_setValue(STORAGE.autoNext, autoNextCheckbox.checked);
    refreshActionState();
    setStatus(
      autoNextCheckbox.checked
        ? autoSubmitCheckbox.checked
          ? "已开启自动下一题：提交确认并等待 1–2 秒后切换。可点击“自动答题”连续执行。"
          : "已开启自动下一题；还需开启“自动提交”才能执行跳题和连续自动答题。"
        : "已关闭提交后自动下一题。",
      autoSubmitCheckbox.checked || !autoNextCheckbox.checked ? "ok" : "info"
    );
  });
  completionSoundCheckbox.addEventListener("change", () => {
    GM_setValue(STORAGE.sound, completionSoundCheckbox.checked);
    if (completionSoundCheckbox.checked) primeCompletionSound();
    setStatus(
      completionSoundCheckbox.checked
        ? "已开启：查询或批量任务结束时会播放“叮叮”提示音。"
        : "已关闭查询结束提示音。",
      "info"
    );
  });
  testSoundButton.addEventListener("click", () => {
    primeCompletionSound();
    if (!playCompletionSound()) {
      setStatus("当前浏览器不支持播放提示音。", "error");
    }
  });
  fillButton.addEventListener("click", fillCurrentQuestion);
  clearButton.addEventListener("click", () => {
    if (busyMode) return;
    clearAnswer();
    resetAllQuestions();
    questionInput.value = "";
    updateCharCount();
    lastLoadedUrl = "";
    setStatus("已清空题目和参考内容。", "info");
  });

  copyButton.addEventListener("click", async () => {
    if (!lastAnswer) return;
    try {
      GM_setClipboard(lastAnswer, "text/plain");
      setStatus("已复制参考内容到剪贴板。", "ok");
    } catch {
      try {
        await navigator.clipboard.writeText(lastAnswer);
        setStatus("已复制参考内容到剪贴板。", "ok");
      } catch {
        setStatus("复制失败，请选中参考内容后手动复制。", "error");
      }
    }
  });

  // PTA 是单页应用；面板打开时，切换到下一道题后重新读取题干。
  window.setInterval(() => {
    if (
      !panel.hidden &&
      !busyMode &&
      isProblemPage()
    ) {
      if (!lastLoadedUrl) {
        if (extractProblems().length) loadQuestionFromPage(false, true);
      } else if (lastLoadedUrl !== location.href) {
        loadQuestionFromPage(true, false);
      }
    }
  }, 1000);

  renderQuestionList();
  refreshActionState();
  const initiallyOpen = Boolean(GM_getValue(STORAGE.open, isProblemPage()));
  setOpen(initiallyOpen, false);
  }

  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      () => window.setTimeout(startHelperUi, 0),
      { once: true }
    );
  } else {
    window.setTimeout(startHelperUi, 0);
  }
})();
