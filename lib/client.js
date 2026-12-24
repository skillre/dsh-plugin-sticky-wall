window.__ModuleLoader__.load({
	id: "@skillre/dsh-plugin-sticky-wall",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// src/types.ts
var ENDPOINT = "skillre-sticky-wall/execute";
var PANEL_ID = "skillre-sticky-wall";
var LIMITS = Object.freeze({
  /**
   * One note's body, in characters.
   *
   * 0.8.0 lifted the old 4000-character cap, because the body now lives in a
   * plain `.md` file rather than a JSON record and a note is allowed to be a
   * real document. This is a resource guard against a pathological file, not a
   * product limit: at 200k characters a note is a short book.
   */
  body: 2e5,
  /** One note's title, in characters. */
  title: 120,
  /** A note's free-form tag list. */
  tags: 8,
  /** One tag, in characters. */
  tag: 32,
  /** Live (non-archived) notes a wall may hold. */
  notes: 400,
  /** Note ids accepted in one request. */
  bulk: 200,
  /** One note file's size on disk, in bytes; larger files are refused unread. */
  fileBytes: 4 * 1024 * 1024,
  /** Newest notes the agent `list` action returns. */
  listLimit: 50,
  /**
   * Association edges a wall may hold.
   *
   * Links are wall-level data (`links.json`), not note fields: one undirected
   * edge per pair of notes. The cap is a rendering and file-size guard, not a
   * product statement — 2000 edges is far more than a scatter of 400 cards can
   * usefully show at once, and keeps the SVG layer and the file small.
   */
  links: 2e3,
  /** Association edges one note may participate in (its degree, both ways). */
  linksPerNote: 64,
  /** One association's optional label, in characters. */
  linkLabel: 80,
  /** The `links.json` file's size on disk; larger files are refused unread. */
  linksFileBytes: 1024 * 1024
});
var COLORS = Object.freeze([
  "yellow",
  "pink",
  "green",
  "blue",
  "purple",
  "orange"
]);
var SORTS = Object.freeze(["pinned", "created", "updated"]);
var WIDTHS = Object.freeze(["sm", "md", "lg"]);
var WIDTH_PX = Object.freeze({
  sm: 178,
  md: 222,
  lg: 276
});
var CENTRE_RESERVE = Object.freeze({ halfWidth: 605, halfHeight: 200 });
var LAYOUT_LIMITS = Object.freeze({
  /** Absolute value of x and y, in world pixels. */
  coord: 2e4,
  /** Absolute rotation, in degrees. */
  rotate: 12
});
function edgeKey(from, to) {
  return from < to ? `${from}|${to}` : `${to}|${from}`;
}

// src/client/api.ts
var ActionError = class extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "ActionError";
  }
};
function unwrap(result) {
  if (result === null || typeof result !== "object" || !("ok" in result)) throw new ActionError("invalid-response", "The Host returned an invalid sticky-wall response.");
  if (!result.ok) throw new ActionError(result.error.code, result.error.message, result.error.details);
  return result.value;
}
function normalizeCounts(raw, notes) {
  if (raw !== void 0 && raw !== null && typeof raw === "object") {
    const total = typeof raw.total === "number" && Number.isFinite(raw.total) ? raw.total : notes.length;
    const archived2 = typeof raw.archived === "number" && Number.isFinite(raw.archived) ? raw.archived : 0;
    const live = typeof raw.live === "number" && Number.isFinite(raw.live) ? raw.live : Math.max(0, total - archived2);
    return { total, live, archived: archived2 };
  }
  const archived = notes.filter((note) => note.archived).length;
  return { total: notes.length, live: notes.length - archived, archived };
}
function createApi(connection, lifetime) {
  const call = async (request, signal) => {
    const signalToUse = signal === void 0 ? lifetime : AbortSignal.any([lifetime, signal]);
    return unwrap(await connection.rpc.call("/api", ENDPOINT, request, signalToUse));
  };
  return {
    async list(includeArchived, sort, signal) {
      const value = await call({ action: "list", includeArchived, sort }, signal);
      const notes = Array.isArray(value?.notes) ? value.notes : [];
      const links = Array.isArray(value?.links) ? value.links : [];
      const linksError = typeof value?.linksError === "string" && value.linksError !== "" ? value.linksError : void 0;
      return {
        notes,
        counts: normalizeCounts(value?.counts, notes),
        links,
        ...linksError === void 0 ? {} : { linksError },
        revision: typeof value?.revision === "number" ? value.revision : 0,
        notesDir: typeof value?.notesDir === "string" ? value.notesDir : "",
        domain: value?.domain ?? { name: "", version: 0 }
      };
    },
    async revision(signal) {
      const value = await call({ action: "revision" }, signal);
      return typeof value?.revision === "number" ? value.revision : -1;
    },
    async create(input, signal, options) {
      const value = await call(
        {
          action: "create",
          note: input,
          ...options?.centreReserve === void 0 ? {} : { centreReserve: options.centreReserve },
          ...options?.links === void 0 ? {} : { links: options.links }
        },
        signal
      );
      const note = value?.changed?.[0];
      if (!note) throw new ActionError("invalid-response", "The Host created no note.");
      return note;
    },
    async update(id, patch, signal) {
      const value = await call({ action: "update", id, patch }, signal);
      const note = value?.changed?.[0];
      if (!note) throw new ActionError("invalid-response", "The Host updated no note.");
      return note;
    },
    async link(from, to, label, signal) {
      const value = await call(
        label === void 0 ? { action: "link", from, to } : { action: "link", from, to, label },
        signal
      );
      const link = value?.link;
      if (!link) throw new ActionError("invalid-response", "The Host did not return the created link.");
      return link;
    },
    async unlink(from, to, signal) {
      const value = await call({ action: "unlink", from, to }, signal);
      if (typeof value?.removed !== "boolean") throw new ActionError("invalid-response", "The Host did not report the removed link.");
      return value.removed;
    },
    async archive(ids, archived, signal) {
      const value = await call({ action: "archive", ids, archived }, signal);
      return Array.isArray(value?.changed) ? value.changed : [];
    },
    async remove(ids, signal) {
      const value = await call({ action: "delete", ids }, signal);
      return Array.isArray(value?.removed) ? value.removed : [];
    },
    async clearArchived(signal) {
      const value = await call({ action: "clear-archived" }, signal);
      return Array.isArray(value?.removed) ? value.removed : [];
    },
    async move(id, layout, signal) {
      const value = await call({ action: "move", id, layout }, signal);
      const note = value?.changed?.[0];
      if (!note) throw new ActionError("invalid-response", "The Host moved no note.");
      return note;
    },
    async arrange(signal, options) {
      const value = await call(
        {
          action: "arrange",
          ...options?.centreReserve === void 0 ? {} : { centreReserve: options.centreReserve },
          ...options?.group === void 0 ? {} : { group: options.group }
        },
        signal
      );
      return Array.isArray(value?.changed) ? value.changed : [];
    }
  };
}

// src/client/text.ts
var NAMESPACE = "skillreStickyWall";
var zh = {
  "nav": "\u4FBF\u7B7E\u5899",
  "title": "\u4FBF\u7B7E\u5899",
  "empty": "\u8FD8\u6CA1\u6709\u4FBF\u7B7E\u3002\u70B9\u300C\u65B0\u5EFA\u300D\u5199\u4E0B\u7B2C\u4E00\u6761\u3002",
  "emptyArchived": "\u5F52\u6863\u533A\u662F\u7A7A\u7684\u3002",
  // Shown when the wall HAS notes but every one of them is archived. Saying
  // "no notes yet" there was false and hid the way back to them.
  "emptyAllArchived": "\u4FBF\u7B7E\u90FD\u6536\u8FDB\u5F52\u6863\u4E86\u3002\u7528\u4E0B\u65B9\u83DC\u5355\u91CC\u7684\u300C\u663E\u793A\u5F52\u6863\u300D\u67E5\u770B\u3002",
  "new": "\u65B0\u5EFA",
  "save": "\u4FDD\u5B58",
  "close": "\u5173\u95ED",
  "cancel": "\u53D6\u6D88",
  "edit": "\u7F16\u8F91",
  "pin": "\u7F6E\u9876",
  "unpin": "\u53D6\u6D88\u7F6E\u9876",
  "archive": "\u5F52\u6863",
  "restore": "\u6062\u590D",
  "delete": "\u5220\u9664",
  "clearArchived": "\u6E05\u7A7A\u5F52\u6863",
  "confirmClear": "\u786E\u5B9A\u6C38\u4E45\u5220\u9664\u6240\u6709\u5F52\u6863\u4FBF\u7B7E\uFF1F",
  "confirmDelete": "\u786E\u5B9A\u5220\u9664\u9009\u4E2D\u7684\u4FBF\u7B7E\uFF1F",
  "showArchived": "\u663E\u793A\u5F52\u6863",
  "hideArchived": "\u9690\u85CF\u5F52\u6863",
  "sortLabel": "\u6392\u5E8F",
  "sortPinned": "\u7F6E\u9876\u4F18\u5148",
  "sortCreated": "\u6309\u521B\u5EFA",
  "sortUpdated": "\u6309\u66F4\u65B0",
  "all": "\u5168\u90E8",
  "filters": "\u7B5B\u9009",
  "search": "\u641C\u7D22\u4FBF\u7B7E\u2026",
  "bodyPlaceholder": "\u5199\u70B9\u4EC0\u4E48\u2026",
  "titlePlaceholder": "\u6807\u9898\uFF08\u53EF\u9009\uFF09",
  "tagsPlaceholder": "\u6807\u7B7E\uFF0C\u7528\u9017\u53F7\u5206\u9694",
  "colorLabel": "\u989C\u8272",
  "saveHint": "\u2318/Ctrl + Enter \u4FDD\u5B58 \xB7 Esc \u53D6\u6D88",
  "count": "{count} \u5F20\u4FBF\u7B7E",
  "loading": "\u52A0\u8F7D\u4E2D\u2026",
  "noResults": "\u6CA1\u6709\u5339\u914D\u7684\u4FBF\u7B7E",
  "retry": "\u91CD\u8BD5",
  "tooLong": "\u5185\u5BB9\u592A\u957F\u4E86",
  "emptyBody": "\u4FBF\u7B7E\u4E0D\u80FD\u4E3A\u7A7A",
  "wallFull": "\u4FBF\u7B7E\u5899\u6EE1\u4E86\uFF0C\u8BF7\u5148\u5F52\u6863\u6216\u5220\u9664\u4E00\u4E9B\u4FBF\u7B7E",
  "more": "\u66F4\u591A",
  "preview": "\u9884\u89C8",
  "widthLabel": "\u5361\u7247\u5BBD\u5EA6",
  "width_sm": "\u5C0F",
  "width_md": "\u4E2D",
  "width_lg": "\u5927",
  "resize": "\u6362\u5C3A\u5BF8",
  "arrange": "\u6574\u7406",
  "arrangeGrouped": "\u6309\u5173\u8054\u6574\u7406",
  "viewLabel": "\u89C6\u56FE",
  "view_canvas": "\u753B\u5E03",
  "view_grid": "\u7F51\u683C",
  "view_list": "\u5217\u8868",
  "zoomLabel": "\u7F29\u653E",
  "zoomIn": "\u653E\u5927",
  "zoomOut": "\u7F29\u5C0F",
  "zoomReset": "\u91CD\u7F6E\u89C6\u56FE",
  "greetMorning": "\u65E9\u4E0A\u597D\uFF0C\u4ECA\u5929\u60F3\u8BB0\u70B9\u4EC0\u4E48\uFF1F",
  "greetAfternoon": "\u4E0B\u5348\u597D\uFF0C\u6709\u4EC0\u4E48\u60F3\u7559\u4E0B\u6765\u7684\uFF1F",
  "greetEvening": "\u665A\u4E0A\u597D\uFF0C\u6536\u4E00\u4E0B\u4ECA\u5929\u7684\u788E\u7247\u3002",
  "greetNight": "\u591C\u6DF1\u4E86\uFF0C\u60F3\u5230\u4EC0\u4E48\u5C31\u5148\u8BB0\u4E0B\u6765\u3002",
  "centreTally": "{count} \u5F20\u4FBF\u7B7E \xB7 {archived} \u5F20\u5DF2\u5F52\u6863",
  "capturePlaceholder": "\u8BB0\u4E0B\u4E00\u4E2A\u7075\u611F\uFF0C\u6216\u7C98\u8D34\u4E00\u4E2A\u94FE\u63A5",
  "captureGo": "\u8BB0\u4E0B",
  // The Markdown body editor and its toolbar. The toolbar groups are ordered
  // from structure to inline so the buttons read as a document outline.
  "editorTitle": "\u7F16\u8F91\u6B63\u6587",
  "editorPreview": "\u9884\u89C8",
  // The reader can be turned back into the writer by double-clicking its body;
  // a title attribute is the only discoverable hint that costs no layout.
  "editorPreviewHint": "\u53CC\u51FB\u6B63\u6587\u8FDB\u5165\u7F16\u8F91",
  // Associations: the canvas edge handle, its picker, and the disconnect action.
  "linkTo": "\u5173\u8054\u5230\u2026",
  "linkMode": "\u8FDE\u7EBF\u6A21\u5F0F",
  "linkModeHint": "\u4ECE\u4EFB\u610F\u4FBF\u7B7E\u62D6\u5230\u53E6\u4E00\u5F20\u5373\u53EF\u8FDE\u7EBF \xB7 Esc \u9000\u51FA",
  "linkModeExit": "\u9000\u51FA",
  "linkPickerTitle": "\u5173\u8054\u4FBF\u7B7E",
  "linkPickerSearch": "\u641C\u7D22\u4FBF\u7B7E\u2026",
  "linkPickerEmpty": "\u6CA1\u6709\u53EF\u5173\u8054\u7684\u4FBF\u7B7E",
  "linkPickerHint": "\u9009\u62E9\u8981\u5173\u8054\u7684\u4FBF\u7B7E",
  "disconnect": "\u65AD\u5F00\u5173\u8054",
  "linksCount": "{count} \u6761\u5173\u8054",
  "relatedNotes": "\u5173\u8054\u4FBF\u7B7E",
  "addRelated": "\u5173\u8054\u2026",
  "noRelated": "\u8FD8\u6CA1\u6709\u5173\u8054\u7684\u4FBF\u7B7E",
  "editorSaved": "\u5DF2\u4FDD\u5B58",
  "editorSaving": "\u4FDD\u5B58\u4E2D\u2026",
  "editorUnsaved": "\u672A\u4FDD\u5B58",
  "editorSaveFailed": "\u4FDD\u5B58\u5931\u8D25\uFF1A{message}",
  "toolbarLabel": "\u7F16\u8F91\u5DE5\u5177\u680F",
  "toolbarStructure": "\u7ED3\u6784",
  "toolbarList": "\u5217\u8868",
  "toolbarTable": "\u8868\u683C",
  "toolbarInline": "\u884C\u5185",
  "toolbarOther": "\u5176\u4ED6",
  "mdH1": "\u6807\u9898 1",
  "mdH2": "\u6807\u9898 2",
  "mdH3": "\u6807\u9898 3",
  "mdQuote": "\u5F15\u7528",
  "mdHr": "\u5206\u5272\u7EBF",
  "mdCodeBlock": "\u4EE3\u7801\u5757",
  "mdBullet": "\u65E0\u5E8F\u5217\u8868",
  "mdOrdered": "\u6709\u5E8F\u5217\u8868",
  "mdTodo": "\u5F85\u529E",
  "mdTable": "\u8868\u683C",
  "mdBold": "\u7C97\u4F53",
  "mdItalic": "\u659C\u4F53",
  "mdStrike": "\u5220\u9664\u7EBF",
  "mdCode": "\u884C\u5185\u4EE3\u7801",
  "mdLink": "\u94FE\u63A5",
  "mdTimestamp": "\u5F53\u524D\u65F6\u95F4",
  // File-level metadata the wall surfaces instead of hiding: a note written by
  // a newer DSH line may carry fields this build cannot honour.
  "metaErrorBadge": "\u5143\u6570\u636E\u5F02\u5E38",
  "metaErrorNewer": "\u7531\u8F83\u65B0\u7248\u672C\u5199\u5165",
  "revealPath": "\u590D\u5236\u6587\u4EF6\u8DEF\u5F84",
  "pathCopied": "\u8DEF\u5F84\u5DF2\u590D\u5236",
  "longNote": "\u957F\u6587",
  // The leave-guard for an unsaved draft: an explicit keep-or-discard choice,
  // never a silent loss.
  "discardDraft": "\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u5185\u5BB9\uFF1F",
  "keepEditing": "\u7EE7\u7EED\u7F16\u8F91",
  "discard": "\u653E\u5F03",
  // The composer sheet is resizable; the grip needs a name for screen readers
  // and a hint for everyone else.
  "resizeSheet": "\u8C03\u6574\u4FBF\u7B7E\u7EB8\u5927\u5C0F",
  "resizeSheetHint": "\u62D6\u52A8\u8C03\u6574\u5927\u5C0F \xB7 \u65B9\u5411\u952E\u5FAE\u8C03\uFF08Shift \u52A0\u5927\u6B65\u957F\uFF09\xB7 0 \u6216\u53CC\u51FB\u6062\u590D\u9ED8\u8BA4"
};
var en = {
  "nav": "Notes",
  "title": "Sticky wall",
  "empty": 'No notes yet. Hit "New" to write the first one.',
  "emptyArchived": "Nothing archived yet.",
  // Shown when the wall HAS notes but every one of them is archived. Saying
  // "no notes yet" there was false and hid the way back to them.
  "emptyAllArchived": 'Every note is in the archive. Use "Show archived" in the menu below to see them.',
  "new": "New",
  "save": "Save",
  "close": "Close",
  "cancel": "Cancel",
  "edit": "Edit",
  "pin": "Pin",
  "unpin": "Unpin",
  "archive": "Archive",
  "restore": "Restore",
  "delete": "Delete",
  "clearArchived": "Clear archive",
  "confirmClear": "Permanently delete every archived note?",
  "confirmDelete": "Delete the selected notes?",
  "showArchived": "Show archived",
  "hideArchived": "Hide archived",
  "sortLabel": "Sort",
  "sortPinned": "Pinned first",
  "sortCreated": "By created",
  "sortUpdated": "By updated",
  "all": "All",
  "filters": "Filter",
  "search": "Search notes\u2026",
  "bodyPlaceholder": "Write something\u2026",
  "titlePlaceholder": "Title (optional)",
  "tagsPlaceholder": "Tags, comma separated",
  "colorLabel": "Color",
  "saveHint": "\u2318/Ctrl + Enter to save \xB7 Esc to cancel",
  "count": "{count} notes",
  "loading": "Loading\u2026",
  "noResults": "No matching notes",
  "retry": "Retry",
  "tooLong": "Too long",
  "emptyBody": "A note cannot be empty",
  "wallFull": "The wall is full \u2014 archive or delete a note first",
  "more": "More",
  "preview": "Preview",
  "widthLabel": "Card width",
  "width_sm": "S",
  "width_md": "M",
  "width_lg": "L",
  "resize": "Resize",
  "arrange": "Tidy",
  "arrangeGrouped": "Tidy by links",
  "viewLabel": "View",
  "view_canvas": "Canvas",
  "view_grid": "Grid",
  "view_list": "List",
  "zoomLabel": "Zoom",
  "zoomIn": "Zoom in",
  "zoomOut": "Zoom out",
  "zoomReset": "Reset view",
  "greetMorning": "Good morning \u2014 what is worth keeping today?",
  "greetAfternoon": "Good afternoon \u2014 anything to jot down?",
  "greetEvening": "Good evening \u2014 collect the loose pieces.",
  "greetNight": "Late night \u2014 capture it before it goes.",
  "centreTally": "{count} notes \xB7 {archived} archived",
  "capturePlaceholder": "Jot an idea, or paste a link",
  "captureGo": "Capture",
  "editorTitle": "Edit body",
  "editorPreview": "Preview",
  "editorPreviewHint": "Double-click the body to edit",
  "linkTo": "Link to\u2026",
  "linkMode": "Link mode",
  "linkModeHint": "Drag from any note onto another to link them \xB7 Esc to exit",
  "linkModeExit": "Exit",
  "linkPickerTitle": "Link a note",
  "linkPickerSearch": "Search notes\u2026",
  "linkPickerEmpty": "No notes to link",
  "linkPickerHint": "Pick the note to link",
  "disconnect": "Disconnect",
  "linksCount": "{count} links",
  "relatedNotes": "Linked notes",
  "addRelated": "Link\u2026",
  "noRelated": "No linked notes yet",
  "editorSaved": "Saved",
  "editorSaving": "Saving\u2026",
  "editorUnsaved": "Unsaved",
  "editorSaveFailed": "Save failed: {message}",
  "toolbarLabel": "Formatting toolbar",
  "toolbarStructure": "Structure",
  "toolbarList": "Lists",
  "toolbarTable": "Table",
  "toolbarInline": "Inline",
  "toolbarOther": "Other",
  "mdH1": "Heading 1",
  "mdH2": "Heading 2",
  "mdH3": "Heading 3",
  "mdQuote": "Quote",
  "mdHr": "Divider",
  "mdCodeBlock": "Code block",
  "mdBullet": "Bullet list",
  "mdOrdered": "Ordered list",
  "mdTodo": "To-do",
  "mdTable": "Table",
  "mdBold": "Bold",
  "mdItalic": "Italic",
  "mdStrike": "Strikethrough",
  "mdCode": "Inline code",
  "mdLink": "Link",
  "mdTimestamp": "Now",
  "metaErrorBadge": "Metadata issue",
  "metaErrorNewer": "Written by a newer version",
  "revealPath": "Copy file path",
  "pathCopied": "Path copied",
  "longNote": "Long note",
  "discardDraft": "Discard unsaved changes?",
  "keepEditing": "Keep editing",
  "discard": "Discard",
  "resizeSheet": "Resize note sheet",
  "resizeSheetHint": "Drag to resize \xB7 Arrow keys to fine-tune (Shift for a bigger step) \xB7 0 or double-click to reset"
};

// src/client/view.tsx
var import_react5 = require("react");

// src/markdown-parse.ts
var INDENT_WIDTH = 2;
var CODE_INDENT = 4;
var MAX_DEPTH = 12;
function stepBudget(lineCount) {
  return Math.max(1e3, lineCount * 64);
}
var FENCE = /^(`{3,}|~{3,})\s*(.*)$/;
var HEADING = /^(#{1,6})\s+(.*)$/;
var RULE = /^(?:[-*_][ \t]*){3,}$/;
var BULLET = /^([-*+])[ \t]+(.*)$/;
var ORDERED = /^(\d{1,9})[.)][ \t]+(.*)$/;
var QUOTE = /^>[ \t]?(.*)$/;
var TABLE_DIVIDER = /^\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/;
function toLine(raw) {
  let width = 0;
  let index = 0;
  while (index < raw.length) {
    const char = raw[index];
    if (char === " ") width += 1;
    else if (char === "	") width += INDENT_WIDTH - width % INDENT_WIDTH;
    else break;
    index += 1;
  }
  return { raw, indent: width, body: raw.slice(index) };
}
function stripColumns(raw, width) {
  let consumed = 0;
  let index = 0;
  while (index < raw.length && consumed < width) {
    const char = raw[index];
    if (char === " ") {
      consumed += 1;
      index += 1;
    } else if (char === "	") {
      consumed += INDENT_WIDTH - consumed % INDENT_WIDTH;
      index += 1;
    } else break;
  }
  return raw.slice(index);
}
function startsBlock(body) {
  return FENCE.test(body) || HEADING.test(body) || RULE.test(body) || BULLET.test(body) || ORDERED.test(body) || QUOTE.test(body) || TABLE_DIVIDER.test(body);
}
function splitRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}
function parseAlign(divider) {
  return splitRow(divider).map((cell) => {
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}
function tableAt(lines, at, to) {
  if (at + 1 >= to) return false;
  const header = lines[at];
  const divider = lines[at + 1];
  if (header === void 0 || divider === void 0) return false;
  return header.body.includes("|") && TABLE_DIVIDER.test(divider.body);
}
function parseOne(lines, index, to, blocks, depth) {
  const line = lines[index];
  if (line === void 0) return index + 1;
  if (depth >= MAX_DEPTH) {
    const literal = [];
    let cursor2 = index;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      literal.push(candidate.body);
      cursor2 += 1;
    }
    const text = literal.join("\n").trim();
    if (text !== "") blocks.push({ kind: "paragraph", text });
    return to;
  }
  const fence = FENCE.exec(line.body);
  if (fence !== null) {
    const marker = fence[1] ?? "```";
    const char = marker.charAt(0);
    const info = (fence[2] ?? "").trim();
    const language = info === "" ? "" : info.split(/[\s{]/)[0] ?? "";
    const body2 = [];
    let cursor2 = index + 1;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      const closing = FENCE.exec(candidate.body);
      if (closing !== null) {
        const closingMarker = closing[1] ?? "";
        if (closingMarker.charAt(0) === char && closingMarker.length >= marker.length) break;
      }
      body2.push(stripColumns(candidate.raw, line.indent));
      cursor2 += 1;
    }
    blocks.push({ kind: "code", text: body2.join("\n"), language });
    return cursor2 < to ? cursor2 + 1 : to;
  }
  const heading = HEADING.exec(line.body);
  if (heading !== null) {
    const level = Math.min(6, (heading[1] ?? "#").length);
    blocks.push({ kind: "heading", level, text: (heading[2] ?? "").trim() });
    return index + 1;
  }
  if (RULE.test(line.body)) {
    blocks.push({ kind: "rule" });
    return index + 1;
  }
  if (QUOTE.test(line.body)) {
    const inner = [];
    let cursor2 = index;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      const match = QUOTE.exec(candidate.body);
      if (match !== null) {
        inner.push(toLine(match[1] ?? ""));
        cursor2 += 1;
        continue;
      }
      if (candidate.body === "") {
        let probe = cursor2;
        while (probe < to && lines[probe]?.body === "") probe += 1;
        const next = lines[probe];
        if (next !== void 0 && QUOTE.test(next.body)) {
          for (let blank = cursor2; blank < probe; blank += 1) inner.push(toLine(""));
          cursor2 = probe;
          continue;
        }
      }
      break;
    }
    blocks.push({ kind: "quote", children: parseRange(inner, 0, inner.length, depth + 1) });
    return Math.max(cursor2, index + 1);
  }
  if (tableAt(lines, index, to)) {
    const header = splitRow(line.body);
    const divider = lines[index + 1];
    const align = parseAlign(divider === void 0 ? "" : divider.body);
    const rows = [];
    let cursor2 = index + 2;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      if (candidate.body === "" || !candidate.body.includes("|")) break;
      if (startsBlock(candidate.body) && !TABLE_DIVIDER.test(candidate.body)) break;
      rows.push(splitRow(candidate.body));
      cursor2 += 1;
    }
    blocks.push({ kind: "table", header, rows, align });
    return cursor2;
  }
  const bullet = BULLET.exec(line.body);
  const ordered = bullet === null ? ORDERED.exec(line.body) : null;
  if (bullet !== null || ordered !== null) {
    const isOrdered = ordered !== null;
    const start = isOrdered ? Number(ordered[1] ?? "1") : 1;
    const baseIndent = line.indent;
    const items = [];
    let cursor2 = index;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      if (candidate.indent !== baseIndent) break;
      const marker = isOrdered ? ORDERED.exec(candidate.body) : BULLET.exec(candidate.body);
      if (marker === null) break;
      let paragraph = marker[2] ?? "";
      const nested = [];
      let separated = false;
      let probe = cursor2 + 1;
      while (probe < to) {
        const next = lines[probe];
        if (next === void 0) break;
        if (next.body === "") {
          let ahead = probe;
          while (ahead < to && lines[ahead]?.body === "") ahead += 1;
          const resumed = lines[ahead];
          if (resumed !== void 0 && resumed.indent >= baseIndent + INDENT_WIDTH) {
            for (let blank = probe; blank < ahead; blank += 1) nested.push("");
            separated = true;
            probe = ahead;
            continue;
          }
          break;
        }
        if (next.indent < baseIndent + INDENT_WIDTH) break;
        const deindented = stripColumns(next.raw, baseIndent + INDENT_WIDTH);
        const deLine = toLine(deindented);
        if (!separated && nested.length === 0 && !startsBlock(deLine.body)) {
          paragraph = paragraph === "" ? deLine.body : `${paragraph}
${deLine.body}`;
          probe += 1;
          continue;
        }
        nested.push(deindented);
        probe += 1;
      }
      items.push({
        text: paragraph,
        children: nested.length > 0 ? parseRange(nested.map(toLine), 0, nested.length, depth + 1) : []
      });
      cursor2 = probe;
      let skip = cursor2;
      while (skip < to && lines[skip]?.body === "") skip += 1;
      const sibling = lines[skip];
      if (sibling !== void 0 && sibling.indent === baseIndent) {
        const siblingMarker = isOrdered ? ORDERED.exec(sibling.body) : BULLET.exec(sibling.body);
        if (siblingMarker !== null) {
          cursor2 = skip;
          continue;
        }
      }
      break;
    }
    blocks.push({ kind: "list", ordered: isOrdered, start, items });
    return Math.max(cursor2, index + 1);
  }
  const previous = index > 0 ? lines[index - 1] : void 0;
  if (line.indent >= CODE_INDENT && (previous === void 0 || previous.body === "")) {
    const body2 = [];
    let cursor2 = index;
    let lastContent = index;
    while (cursor2 < to) {
      const candidate = lines[cursor2];
      if (candidate === void 0) break;
      if (candidate.body === "") {
        body2.push("");
        cursor2 += 1;
        continue;
      }
      if (candidate.indent < CODE_INDENT) break;
      body2.push(stripColumns(candidate.raw, CODE_INDENT));
      lastContent = cursor2;
      cursor2 += 1;
    }
    while (body2.length > 0 && body2[body2.length - 1] === "") body2.pop();
    blocks.push({ kind: "indentedCode", text: body2.join("\n") });
    return lastContent + 1;
  }
  const body = [line.body];
  let cursor = index + 1;
  while (cursor < to) {
    const next = lines[cursor];
    if (next === void 0) break;
    if (next.body === "") break;
    if (startsBlock(next.body)) break;
    if (tableAt(lines, cursor, to)) break;
    body.push(next.body);
    cursor += 1;
  }
  blocks.push({ kind: "paragraph", text: body.join("\n") });
  return cursor;
}
function parseRange(lines, from, to, depth) {
  const blocks = [];
  let index = from;
  const budget = stepBudget(Math.max(1, to - from));
  for (let step = 0; index < to; step += 1) {
    if (step > budget) break;
    const line = lines[index];
    if (line === void 0) break;
    if (line.body === "") {
      index += 1;
      continue;
    }
    const next = parseOne(lines, index, to, blocks, depth);
    index = next > index ? next : index + 1;
  }
  return blocks;
}
function parseBlocks(source) {
  const text = typeof source === "string" ? source : "";
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map(toLine);
  return parseRange(lines, 0, lines.length, 0);
}
function stripInlineMarkdown(text) {
  let out = text;
  out = out.replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1");
  out = out.replace(/!\[([^\]]*)\]\([^)\s]*\)/g, "$1");
  out = out.replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1");
  out = out.replace(/`+([^`]*)`+/g, "$1");
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, "$1");
  out = out.replace(/\*\*([^*]+)\*\*/g, "$1");
  out = out.replace(/\*([^*]+)\*/g, "$1");
  out = out.replace(/~~([^~]+)~~/g, "$1");
  out = out.replace(/(^|[^A-Za-z0-9])___([^_]+)___(?![A-Za-z0-9])/g, "$1$2");
  out = out.replace(/(^|[^A-Za-z0-9])__([^_]+)__(?![A-Za-z0-9])/g, "$1$2");
  out = out.replace(/(^|[^A-Za-z0-9])_([^_]+)_(?![A-Za-z0-9])/g, "$1$2");
  return out;
}
function flattenWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}
function truncateDigest(text, limit) {
  if (text.length <= limit) return text;
  let cut = limit;
  const code = text.charCodeAt(cut - 1);
  if (code >= 55296 && code <= 56319) cut -= 1;
  return `${text.slice(0, cut).replace(/\s+$/, "")}\u2026`;
}
function firstVisibleText(block) {
  switch (block.kind) {
    case "rule":
      return "";
    case "code":
    case "indentedCode":
      return block.text.split("\n")[0] ?? "";
    case "table":
      return block.header.join(" ");
    case "quote": {
      for (const child of block.children) {
        const text = firstVisibleText(child);
        if (text !== "") return text;
      }
      return "";
    }
    case "list": {
      for (const item of block.items) {
        const own = item.text.replace(/^\[[ xX]\]\s*/, "");
        if (own !== "") return own;
        for (const child of item.children) {
          const text = firstVisibleText(child);
          if (text !== "") return text;
        }
      }
      return "";
    }
    case "heading":
    case "paragraph":
    default:
      return block.text;
  }
}
function plainTextSummary(source, max = 90) {
  const limit = Number.isFinite(max) ? Math.floor(max) : 0;
  if (limit <= 0) return "";
  const raw = typeof source === "string" ? source : "";
  let blocks;
  try {
    blocks = parseBlocks(raw);
  } catch {
    return truncateDigest(flattenWhitespace(stripInlineMarkdown(raw)), limit);
  }
  for (const block of blocks) {
    const candidate = firstVisibleText(block);
    const digest = flattenWhitespace(stripInlineMarkdown(candidate));
    if (digest !== "") return truncateDigest(digest, limit);
  }
  return "";
}
function safeHref(raw) {
  const value = raw.trim();
  if (value === "") return void 0;
  if (/^(?:https?|mailto):/i.test(value)) return value;
  if (/^www\./i.test(value)) return `https://${value}`;
  return void 0;
}

// src/layout.ts
var GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
var PREVIEW_STEP = 196;
var PREVIEW_NOMINAL_HEIGHT = 200;
var PREVIEW_SQUASH = 1.4;
var PREVIEW_TILT = 4;
function hash(text) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value >>> 0;
}
function unit(text) {
  return hash(text) / 4294967296;
}
function round(value) {
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}
function clampLayout(layout) {
  const coord = LAYOUT_LIMITS.coord;
  const tilt = LAYOUT_LIMITS.rotate;
  return {
    x: round(Math.min(coord, Math.max(-coord, Number(layout.x) || 0))),
    y: round(Math.min(coord, Math.max(-coord, Number(layout.y) || 0))),
    rotate: round(Math.min(tilt, Math.max(-tilt, Number(layout.rotate) || 0))),
    width: layout.width
  };
}
function previewWidth(id) {
  const roll = unit(`${id}:w`);
  if (roll < 0.42) return "md";
  if (roll < 0.74) return "sm";
  return "lg";
}
var MAX_CARD_HEIGHT = Object.freeze({
  sm: 236,
  md: 288,
  lg: 336
});
function columns(text) {
  let total = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    total += code >= 4352 && (code <= 4447 || code >= 11904 && code <= 42191 || code >= 44032 && code <= 55203 || code >= 63744 && code <= 64255 || code >= 65072 && code <= 65103 || code >= 65280 && code <= 65376 || code >= 65504 && code <= 65510) ? 2 : 1;
  }
  return total;
}
function estimateHeight(note, width) {
  const columnsPerLine = columnsPerLineFor(width);
  let lines = bodyLines(note.body, columnsPerLine);
  if (note.title !== "") {
    const titleColumns = columnsPerLineFor(width, 0.92);
    lines += Math.max(1, Math.ceil(columns(note.title) / titleColumns));
  }
  if (note.tags.length > 0) {
    let pillColumns = 0;
    for (const tag of note.tags) pillColumns += columns(tag) + 4;
    lines += Math.max(1, Math.ceil(pillColumns / columnsPerLine));
  }
  const clamped = Math.min(16, Math.max(2, lines));
  const estimated = Math.round(58 + clamped * 19);
  return Math.min(estimated, MAX_CARD_HEIGHT[width]);
}
function bodyLines(body, columnsPerLine) {
  let lines = 0;
  let level = 1;
  for (const block of parseBlocks(body)) {
    if (block.kind === "heading") level = block.level;
    lines += blockLines(block, Math.max(8, columnsPerLine - HEADING_INDENT_COLUMNS * (level - 1)));
  }
  return lines;
}
var HEADING_INDENT_COLUMNS = 0.7 * 13 / 7.1;
var HEADING_MARGIN_LINES = Object.freeze({
  1: 1.05,
  2: 0.9,
  3: 0.8,
  4: 0.75,
  5: 0.7,
  6: 0.7
});
function blockLines(block, columnsPerLine) {
  switch (block.kind) {
    case "rule":
      return 1.2;
    case "code":
    case "indentedCode": {
      const count = block.text === "" ? 1 : block.text.split("\n").length;
      return count * 0.95 + 1.3;
    }
    case "table": {
      const rows = block.rows.length + 1;
      return rows * 1.25 + 0.6;
    }
    case "heading":
      return Math.max(1, Math.ceil(columns(block.text) / columnsPerLine)) + (HEADING_MARGIN_LINES[block.level] ?? 0.7);
    case "quote":
    case "paragraph":
      return paragraphLines(block.kind === "quote" ? blockText(block) : block.text, columnsPerLine, 0) + (block.kind === "quote" ? 0.5 : 0.5);
    case "list": {
      let lines = 0.5;
      for (const item of block.items) {
        const marker = 2;
        lines += paragraphLines(item.text, Math.max(8, columnsPerLine - marker), 0);
        for (const child of item.children) lines += blockLines(child, Math.max(8, columnsPerLine - 2));
        lines += 0.12;
      }
      return lines;
    }
    default:
      return 1;
  }
}
function blockText(block) {
  const parts = [];
  for (const child of block.kind === "quote" ? block.children : []) {
    if (child.kind === "paragraph" || child.kind === "heading") parts.push(child.text);
    else if (child.kind === "list") parts.push(child.items.map((item) => item.text).join(" "));
    else if (child.kind === "code" || child.kind === "indentedCode") parts.push(child.text);
    else if (child.kind === "table") parts.push(child.header.join(" "));
  }
  return parts.join("\n");
}
function paragraphLines(text, columnsPerLine, extra) {
  let lines = extra;
  for (const part of text.split("\n")) {
    if (part.trim() === "") {
      lines += 0.4;
      continue;
    }
    lines += Math.max(1, Math.ceil(columns(part) / columnsPerLine));
  }
  return lines;
}
function columnsPerLineFor(width, density = 1) {
  return Math.max(8, Math.floor((WIDTH_PX[width] - 26) / 7.1 * density));
}
function layoutOf(note, index) {
  return note.layout ?? previewLayout(note, index);
}
function previewLayout(note, index) {
  const width = previewWidth(note.id);
  const reserve = CENTRE_RESERVE;
  const widest = Math.max(...Object.values(WIDTH_PX));
  const startRadius = Math.hypot(reserve.halfWidth, reserve.halfHeight) + Math.hypot(widest, PREVIEW_NOMINAL_HEIGHT) / 2;
  const radius = PREVIEW_STEP * Math.sqrt(Math.max(0, index) + (startRadius / PREVIEW_STEP) ** 2);
  const theta = index * GOLDEN_ANGLE + (unit(`${note.id}:pa`) - 0.5) * 0.55;
  return clampLayout({
    x: Math.cos(theta) * radius * PREVIEW_SQUASH - WIDTH_PX[width] / 2,
    y: Math.sin(theta) * radius - PREVIEW_NOMINAL_HEIGHT / 2,
    rotate: (unit(`${note.id}:pr`) - 0.5) * 2 * PREVIEW_TILT,
    width
  });
}
function rotatedExtent(width, height, rotate) {
  const radians = Math.abs(rotate) * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { width: width * cos + height * sin, height: height * cos + width * sin };
}
var RESERVE_EPSILON = 0.05;
function clearsReserve(box, reserve) {
  return !(box.x < reserve.x + reserve.halfWidth - RESERVE_EPSILON && box.x + box.width > reserve.x - reserve.halfWidth + RESERVE_EPSILON && box.y < reserve.y + reserve.halfHeight - RESERVE_EPSILON && box.y + box.height > reserve.y - reserve.halfHeight + RESERVE_EPSILON);
}
function normalizeReserve(raw) {
  const cap = LAYOUT_LIMITS.coord / 4;
  const clampHalf = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return 0;
    return Math.min(cap, number);
  };
  const clampCoord = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.min(LAYOUT_LIMITS.coord, Math.max(-LAYOUT_LIMITS.coord, number));
  };
  return {
    x: clampCoord(raw?.x ?? 0),
    y: clampCoord(raw?.y ?? 0),
    halfWidth: clampHalf(raw?.halfWidth),
    halfHeight: clampHalf(raw?.halfHeight)
  };
}
function pushOutOfReserve(note, layout, reserve = CENTRE_RESERVE) {
  const rect = normalizeReserve(reserve);
  const box = footprintOf(note, layout);
  if (clearsReserve(box, rect)) return layout;
  const moves = [
    { dx: rect.x - rect.halfWidth - (box.x + box.width), dy: 0 },
    { dx: rect.x + rect.halfWidth - box.x, dy: 0 },
    { dx: 0, dy: rect.y - rect.halfHeight - (box.y + box.height) },
    { dx: 0, dy: rect.y + rect.halfHeight - box.y }
  ];
  let best = moves[0];
  for (const move of moves) {
    if (Math.abs(move.dx) + Math.abs(move.dy) < Math.abs(best.dx) + Math.abs(best.dy)) best = move;
  }
  return clampLayout({ ...layout, x: layout.x + best.dx, y: layout.y + best.dy });
}
function footprintOf(note, layout) {
  const cardWidth = WIDTH_PX[layout.width];
  const cardHeight = estimateHeight(note, layout.width);
  const extent = rotatedExtent(cardWidth, cardHeight, layout.rotate);
  const centreX = layout.x + cardWidth / 2;
  const centreY = layout.y + cardHeight / 2;
  return { x: centreX - extent.width / 2, y: centreY - extent.height / 2, width: extent.width, height: extent.height };
}

// src/client/edges.ts
var ENDPOINT_GAP = 6;
var SHORT_LINK = 16;
var BOUNDS_PADDING = 12;
function n(value) {
  return (Math.round(value * 100) / 100).toString();
}
function unit2(text) {
  let hash2 = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash2 ^= text.charCodeAt(index);
    hash2 = Math.imul(hash2, 16777619);
  }
  return (hash2 >>> 0) / 4294967296;
}
function cardBoxOf(note, layout) {
  const width = WIDTH_PX[layout.width];
  const height = estimateHeight(note, layout.width);
  return {
    cx: layout.x + width / 2,
    cy: layout.y + height / 2,
    halfWidth: width / 2,
    halfHeight: height / 2,
    rotate: layout.rotate
  };
}
function boundaryPoint(box, towardX, towardY, gap = 0) {
  const halfWidth = Math.max(0, box.halfWidth);
  const halfHeight = Math.max(0, box.halfHeight);
  let dx = towardX - box.cx;
  let dy = towardY - box.cy;
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) {
    dx = 1;
    dy = 0;
  }
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const radians = box.rotate * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const tx = Math.abs(lx) < 1e-9 ? Number.POSITIVE_INFINITY : halfWidth / Math.abs(lx);
  const ty = Math.abs(ly) < 1e-9 ? Number.POSITIVE_INFINITY : halfHeight / Math.abs(ly);
  const t = Math.min(tx, ty);
  const borderX = Number.isFinite(t) ? lx * t : 0;
  const borderY = Number.isFinite(t) ? ly * t : 0;
  const worldX = borderX * cos - borderY * sin;
  const worldY = borderX * sin + borderY * cos;
  return {
    x: box.cx + worldX + ux * gap,
    y: box.cy + worldY + uy * gap
  };
}
function curvatureOf(key, distance) {
  if (!(distance > 0) || !Number.isFinite(distance)) return 0;
  const magnitude = (0.06 + 0.06 * unit2(key)) * distance;
  const sign = unit2(`${key}\0side`) < 0.5 ? -1 : 1;
  return magnitude * sign;
}
function shortGeometry(a, b, key) {
  const start = { x: a.cx, y: a.cy };
  const end = { x: b.cx, y: b.cy };
  const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return {
    key,
    start,
    end,
    control: mid,
    mid,
    d: `M ${n(start.x)} ${n(start.y)} Q ${n(mid.x)} ${n(mid.y)} ${n(end.x)} ${n(end.y)}`
  };
}
function linkGeometry(a, b, key) {
  const dx = b.cx - a.cx;
  const dy = b.cy - a.cy;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance <= SHORT_LINK) return shortGeometry(a, b, key);
  const start = boundaryPoint(a, b.cx, b.cy, ENDPOINT_GAP);
  const end = boundaryPoint(b, a.cx, a.cy, ENDPOINT_GAP);
  const ux = dx / distance;
  const uy = dy / distance;
  const bend = curvatureOf(key, distance);
  const control = {
    x: (start.x + end.x) / 2 - uy * bend,
    y: (start.y + end.y) / 2 + ux * bend
  };
  const mid = {
    x: 0.25 * start.x + 0.5 * control.x + 0.25 * end.x,
    y: 0.25 * start.y + 0.5 * control.y + 0.25 * end.y
  };
  return {
    key,
    start,
    end,
    control,
    mid,
    d: `M ${n(start.x)} ${n(start.y)} Q ${n(control.x)} ${n(control.y)} ${n(end.x)} ${n(end.y)}`
  };
}
function linkBounds(geometries, padding = BOUNDS_PADDING) {
  if (geometries.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const geometry of geometries) {
    for (const point of [geometry.start, geometry.control, geometry.end]) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  const pad = Math.max(0, padding);
  return {
    x: minX - pad,
    y: minY - pad,
    width: Math.max(1, maxX - minX + pad * 2),
    height: Math.max(1, maxY - minY + pad * 2)
  };
}

// src/client/link-layer.tsx
var import_react = require("react");
var import_jsx_runtime = require("react/jsx-runtime");
var DENSE_LINKS = 120;
var LINE_WIDTH = 1.6;
var BOUNDS_PADDING2 = 16;
function LinkLayer({ links, boxes, zoom, focusKey = null, focusId = null, dimmed = false, onSelect, titles }) {
  const items = (0, import_react.useMemo)(() => {
    const next = [];
    for (const link of links) {
      const from = boxes.get(link.from);
      const to = boxes.get(link.to);
      if (from === void 0 || to === void 0) continue;
      const key = edgeKey(link.from, link.to);
      next.push({ key, from: link.from, to: link.to, label: link.label, geometry: linkGeometry(from, to, key) });
    }
    next.sort((left, right) => left.key < right.key ? -1 : left.key > right.key ? 1 : 0);
    return next;
  }, [links, boxes]);
  const bounds = (0, import_react.useMemo)(() => items.length === 0 ? null : linkBounds(items.map((item) => item.geometry), BOUNDS_PADDING2), [items]);
  if (bounds === null) return null;
  const safeZoom = Math.max(0.1, zoom);
  const dotRadius = 2.5 / safeZoom;
  const hitWidth = 14 / safeZoom;
  const labelFont = 11 / safeZoom;
  const labelHalo = 3 / safeZoom;
  const density = items.length > DENSE_LINKS ? "dense" : "normal";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "svg",
    {
      className: "skw-links",
      "data-density": density,
      "data-count": items.length,
      style: {
        left: `${bounds.x}px`,
        top: `${bounds.y}px`,
        width: `${bounds.width}px`,
        height: `${bounds.height}px`
      },
      viewBox: `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`,
      "aria-hidden": "true",
      children: items.map((item) => {
        const focused = focusKey === item.key;
        const related = focusId !== null && (item.from === focusId || item.to === focusId);
        const tone = focusKey !== null ? focused ? "focus" : "dim" : focusId !== null ? related ? "related" : dimmed ? "dim" : "normal" : "normal";
        return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "g",
          {
            className: "skw-link",
            "data-key": item.key,
            "data-tone": tone,
            "data-focus": focused ? "true" : void 0,
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "path",
                {
                  className: "skw-link-hit",
                  d: item.geometry.d,
                  strokeWidth: hitWidth,
                  tabIndex: onSelect === void 0 ? void 0 : 0,
                  role: onSelect === void 0 ? void 0 : "button",
                  "aria-label": onSelect === void 0 ? void 0 : `${titles?.get(item.from) ?? item.from} \u2194 ${titles?.get(item.to) ?? item.to}`,
                  onPointerDown: onSelect === void 0 ? void 0 : (event) => {
                    event.stopPropagation();
                  },
                  onClick: onSelect === void 0 ? void 0 : (event) => {
                    event.stopPropagation();
                    onSelect(item.key);
                  },
                  onKeyDown: onSelect === void 0 ? void 0 : (event) => {
                    if (event.key !== "Enter" && event.key !== " ") return;
                    event.preventDefault();
                    event.stopPropagation();
                    onSelect(item.key);
                  }
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { className: "skw-link-line", d: item.geometry.d, strokeWidth: LINE_WIDTH / safeZoom }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { className: "skw-link-dot", cx: item.geometry.start.x, cy: item.geometry.start.y, r: dotRadius }),
              /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { className: "skw-link-dot", cx: item.geometry.end.x, cy: item.geometry.end.y, r: dotRadius }),
              focused && item.label !== void 0 && item.label !== "" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
                "text",
                {
                  className: "skw-link-label",
                  x: item.geometry.mid.x,
                  y: item.geometry.mid.y,
                  textAnchor: "middle",
                  dominantBaseline: "central",
                  style: { fontSize: `${labelFont}px`, strokeWidth: `${labelHalo}px` },
                  children: item.label
                }
              )
            ]
          },
          item.key
        );
      })
    }
  );
}

// src/client/link-picker.tsx
var import_react2 = require("react");

// src/client/markdown.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var TASK = /^\[([ xX])\][ \t]+([\s\S]*)$/;
var ESCAPABLE = /* @__PURE__ */ new Set(["\\", "`", "*", "_", "{", "}", "[", "]", "(", ")", "#", "+", "-", ".", "!", ">", "~", "|"]);
var LINK = /\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))*)\)/y;
var AUTOLINK = /(?:https?:\/\/|www\.)[^\s<>()]+/y;
function runLength(text, from, char) {
  let length = 0;
  while (text.charAt(from + length) === char) length += 1;
  return length;
}
function isWordChar(text, at) {
  const char = text.charAt(at);
  if (char === "") return false;
  return /[A-Za-z0-9]/.test(char);
}
function findClosing(text, from, delimiter, failed) {
  if (failed !== void 0 && failed.has(from)) return -1;
  const char = delimiter.charAt(0);
  const underscore = char === "_";
  let index = from;
  while (index < text.length) {
    const found = text.indexOf(delimiter, index);
    if (found === -1) {
      failed?.add(from);
      return -1;
    }
    let backslashes = 0;
    for (let probe = found - 1; probe >= 0 && text.charAt(probe) === "\\"; probe -= 1) backslashes += 1;
    if (backslashes % 2 === 1) {
      index = found + delimiter.length;
      continue;
    }
    if (underscore && isWordChar(text, found + delimiter.length)) {
      index = found + delimiter.length;
      continue;
    }
    if (runLength(text, found, char) < delimiter.length) {
      index = found + 1;
      continue;
    }
    return found;
  }
  failed?.add(from);
  return -1;
}
function renderInline(text, keyPrefix = "i", inLink = false) {
  const nodes = [];
  let buffer = "";
  let counter = 0;
  let index = 0;
  const failedClosers = /* @__PURE__ */ new Map();
  const failedFor = (delimiter) => {
    let set = failedClosers.get(delimiter);
    if (set === void 0) {
      set = /* @__PURE__ */ new Set();
      failedClosers.set(delimiter, set);
    }
    return set;
  };
  const nextKey = () => `${keyPrefix}-${counter++}`;
  const flush = () => {
    if (buffer === "") return;
    const parts = buffer.split("\n");
    parts.forEach((part, position) => {
      if (part !== "") nodes.push(part);
      if (position < parts.length - 1) nodes.push(/* @__PURE__ */ (0, import_jsx_runtime2.jsx)("br", {}, nextKey()));
    });
    buffer = "";
  };
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === "\\") {
      const escaped = text.charAt(index + 1);
      if (ESCAPABLE.has(escaped)) {
        buffer += escaped;
        index += 2;
        continue;
      }
    }
    if (char === "`") {
      const open = runLength(text, index, "`");
      const closing = findClosing(text, index + open, "`".repeat(open), failedFor("`".repeat(open)));
      if (closing !== -1) {
        flush();
        const inner = text.slice(index + open, closing);
        const trimmed = inner.length > 2 && inner.startsWith(" ") && inner.endsWith(" ") ? inner.slice(1, -1) : inner;
        nodes.push(/* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { className: "skw-md-code", children: trimmed }, nextKey()));
        index = closing + open;
        continue;
      }
      buffer += "`".repeat(open);
      index += open;
      continue;
    }
    if (char === "*" || char === "_") {
      const run = runLength(text, index, char);
      const opens = char !== "_" || !isWordChar(text, index - 1);
      if (opens && run >= 3) {
        const delimiter = char.repeat(3);
        const closing = findClosing(text, index + 3, delimiter, failedFor(delimiter));
        if (closing > index + 3) {
          flush();
          nodes.push(
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("em", { children: renderInline(text.slice(index + 3, closing), `${keyPrefix}-se`) }) }, nextKey())
          );
          index = closing + 3;
          continue;
        }
      }
      if (opens && run >= 2) {
        const delimiter = char + char;
        const closing = findClosing(text, index + 2, delimiter, failedFor(delimiter));
        if (closing > index + 2) {
          flush();
          nodes.push(
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { children: renderInline(text.slice(index + 2, closing), `${keyPrefix}-s`) }, nextKey())
          );
          index = closing + 2;
          continue;
        }
      }
      if (opens && run === 1) {
        const closing = findClosing(text, index + 1, char, failedFor(char));
        if (closing > index + 1) {
          flush();
          nodes.push(/* @__PURE__ */ (0, import_jsx_runtime2.jsx)("em", { children: renderInline(text.slice(index + 1, closing), `${keyPrefix}-e`) }, nextKey()));
          index = closing + 1;
          continue;
        }
      }
      buffer += char.repeat(run);
      index += run;
      continue;
    }
    if (char === "~" && text.startsWith("~~", index)) {
      const closing = findClosing(text, index + 2, "~~", failedFor("~~"));
      if (closing > index + 2) {
        flush();
        nodes.push(/* @__PURE__ */ (0, import_jsx_runtime2.jsx)("s", { children: renderInline(text.slice(index + 2, closing), `${keyPrefix}-d`) }, nextKey()));
        index = closing + 2;
        continue;
      }
    }
    if (char === "[" && !inLink) {
      const close = text.indexOf("]", index + 1);
      const match = close === -1 || text.charAt(close + 1) !== "(" ? null : (LINK.lastIndex = index, LINK.exec(text));
      if (match !== null) {
        flush();
        const label = match[1] ?? "";
        const href = safeHref(match[2] ?? "");
        nodes.push(
          href === void 0 ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { children: label }, nextKey()) : /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("a", { className: "skw-md-link", href, target: "_blank", rel: "noreferrer noopener", children: renderInline(label, `${keyPrefix}-l`, true) }, nextKey())
        );
        index += match[0].length;
        continue;
      }
    }
    if (!inLink && (char === "h" || char === "w")) {
      AUTOLINK.lastIndex = index;
      const match = AUTOLINK.exec(text);
      if (match !== null) {
        const raw = match[0];
        const trimmed = raw.replace(/[.,;:!?]+$/, "");
        const href = safeHref(trimmed);
        if (href !== void 0) {
          flush();
          nodes.push(
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("a", { className: "skw-md-link", href, target: "_blank", rel: "noreferrer noopener", children: trimmed }, nextKey())
          );
          index += trimmed.length;
          continue;
        }
      }
    }
    buffer += char;
    index += 1;
  }
  flush();
  return nodes;
}
function renderTask(item, key) {
  const match = TASK.exec(item);
  if (match === null) return renderInline(item, key);
  const checked = (match[1] ?? " ") !== " ";
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("span", { className: "skw-md-task", "data-checked": checked, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "skw-md-box", "aria-hidden": "true", children: checked ? "\u2713" : "" }),
    renderInline(match[2] ?? "", `${key}t`)
  ] }, key);
}
function renderBlock(block, key) {
  switch (block.kind) {
    case "heading": {
      const Tag = `h${Math.min(block.level + 2, 6)}`;
      return (
        // The tag is capped at h6, so levels 4-6 all arrive as h6 and the type
        // scale alone cannot tell them apart. `data-level` keeps the `#` count
        // the writer typed, and the stylesheet uses it to show the hierarchy as
        // an indent step.
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Tag, { className: "skw-md-heading", "data-level": block.level, children: renderInline(block.text, `${key}h`) }, key)
      );
    }
    case "code":
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { className: "skw-md-pre", "data-language": block.language === "" ? void 0 : block.language, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { children: block.text }) }, key);
    case "indentedCode":
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("pre", { className: "skw-md-pre", children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("code", { children: block.text }) }, key);
    case "quote":
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("blockquote", { className: "skw-md-quote", children: block.children.map((child, position) => renderBlock(child, `${key}q${position}`)) }, key);
    case "rule":
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("hr", { className: "skw-md-rule" }, key);
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Tag, { className: "skw-md-list", start: block.ordered && block.start !== 1 ? block.start : void 0, children: block.items.map((item, position) => {
        const itemKey = `${key}-${position}`;
        const hasChildren = item.children.length > 0;
        return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("li", { children: [
          item.text === "" ? null : renderTask(item.text, `${itemKey}t`),
          hasChildren ? item.children.map((child, childIndex) => renderBlock(child, `${itemKey}c${childIndex}`)) : null
        ] }, itemKey);
      }) }, key);
    }
    case "table":
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("table", { className: "skw-md-table", children: [
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: block.header.map((cell, position) => {
          const align = block.align[position] ?? null;
          return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("th", { style: align === null ? void 0 : { textAlign: align }, children: renderInline(cell, `${key}h${position}`) }, `${key}-h-${position}`);
        }) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tbody", { children: block.rows.map((row, rowIndex) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: row.map((cell, position) => {
          const align = block.align[position] ?? null;
          return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: align === null ? void 0 : { textAlign: align }, children: renderInline(cell, `${key}r${rowIndex}${position}`) }, `${key}-r-${rowIndex}-${position}`);
        }) }, `${key}-r-${rowIndex}`)) })
      ] }, key);
    case "paragraph":
    default:
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "skw-md-p", children: renderInline(block.text, `${key}p`) }, key);
  }
}
function outlineOf(blocks) {
  const root = [];
  const open = [];
  for (const block of blocks) {
    if (block.kind !== "heading") {
      const parent2 = open[open.length - 1];
      if (parent2 === void 0) root.push(block);
      else parent2.children.push(block);
      continue;
    }
    while (open.length > 0 && open[open.length - 1].level >= block.level) open.pop();
    const section = { kind: "section", level: block.level, heading: block, children: [] };
    const parent = open[open.length - 1];
    if (parent === void 0) root.push(section);
    else parent.children.push(section);
    open.push(section);
  }
  return root;
}
function renderNode(node, key, parentLevel) {
  if (node.kind !== "section") return renderBlock(node, key);
  const indent = Math.max(0, Math.min(5, node.level - parentLevel));
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("section", { className: "skw-md-section", "data-level": node.level, "data-indent": indent, children: [
    renderBlock(node.heading, `${key}h`),
    node.children.map((child, index) => renderNode(child, `${key}n${index}`, node.level))
  ] }, key);
}
function Markdown({ source, compact = false }) {
  let blocks;
  try {
    blocks = parseBlocks(source);
  } catch {
    return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "skw-md", "data-compact": compact, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("p", { className: "skw-md-p", children: typeof source === "string" ? source : "" }) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "skw-md", "data-compact": compact, children: outlineOf(blocks).map((node, index) => renderNode(node, `b${index}`, 1)) });
}

// src/client/styles.ts
var WALL_CSS = `
.skw-page {
  position: relative; height: 100%; display: flex; flex-direction: column;
  background-color: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 20px;
  overflow: hidden; -webkit-font-smoothing: antialiased;
}
.skw-page *, .skw-page *::before, .skw-page *::after { box-sizing: border-box; }
.skw-page button { font: inherit; }
.skw-btn { height: 28px; padding: 0 10px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 7px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); cursor: pointer; white-space: nowrap; }
.skw-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-btn[disabled] { opacity: .5; cursor: default; }
.skw-btn-primary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: var(--dsw-alias-label-primary-foreground); font-weight: 500; }
.skw-btn-primary:hover { background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary-foreground); filter: brightness(1.06); }
.skw-btn-quiet { border-color: transparent; background: transparent; }
.skw-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: transparent; background: transparent; }
.skw-btn-danger:hover { background: var(--dsw-alias-state-error-secondary); color: var(--dsw-alias-label-primary-foreground); }

.skw-dock .skw-search-wrap { position: relative; flex: 0 1 190px; min-width: 96px; display: flex; align-items: center; }
.skw-search-icon { position: absolute; left: 9px; display: flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.skw-search { width: 100%; height: 30px; padding: 0 10px 0 29px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); transition: border-color .12s ease, box-shadow .12s ease; }
.skw-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-search:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
/* Chips: one row of quiet pills, the active one filled. No boxed segments, so
   filters, sorting and the archive toggle stop reading as three boxes. */
.skw-seg { display: inline-flex; gap: 4px; }
.skw-seg button { height: 28px; padding: 0 9px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 12.5px; transition: background .12s ease, color .12s ease; }
.skw-seg button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-seg button[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font-weight: 550; }
.skw-seg button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-count { font-size: 11.5px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; padding: 0 4px; }

.skw-body { flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 18px 22px 118px; }
.skw-body[data-view="canvas"] { padding: 0; overflow: hidden; position: relative; }
/* The grid and the list are scrolled under the floating dock, so their bottom
   padding clears it instead of hiding the last row behind it. */
.skw-list-empty { margin: 40px auto; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
/* Masonry-style columns, not a row grid: cards keep their natural height and
   short notes no longer sit in a tall row with dead space underneath. */
.skw-grid { column-count: 5; column-gap: 14px; }
@media (max-width: 1500px) { .skw-grid { column-count: 4; } }
@media (max-width: 1180px) { .skw-grid { column-count: 3; } }
@media (max-width: 860px)  { .skw-grid { column-count: 2; } }
@media (max-width: 560px)  { .skw-grid { column-count: 1; } }

/* The free canvas.
   One clipping viewport holding one transformed world. The camera is
   translate3d(pan) scale(zoom) on .skw-world, written imperatively, so a pan or
   a zoom never re-renders React and never triggers layout. Cards keep left/top
   in world coordinates and a rotate(); the drag is the only thing that writes
   their transform, and it is removed on drop. */
.skw-canvas {
  position: relative; width: 100%; height: 100%; overflow: hidden;
  /* The dot grid lives on the viewport and is shifted/scaled with the camera, so
     the paper moves under the cards instead of staying a screen texture. */
  background-image: radial-gradient(circle at 1px 1px, var(--dsw-alias-border-l1) 1px, transparent 0);
  background-size: 22px 22px;
  cursor: grab; touch-action: none;
  user-select: none; -webkit-user-select: none;
}
.skw-canvas[data-panning="true"] { cursor: grabbing; }
.skw-canvas[data-panning="true"] .skw-note { cursor: grabbing; }
.skw-world {
  position: absolute; left: 0; top: 0; width: 0; height: 0;
  transform-origin: 0 0;
  /* The world wrapper is a zero-sized origin marker; cards position themselves
     from it. Promoting it once keeps pan/zoom on the compositor. */
  will-change: transform;
}

/* The association layer.
   One SVG inside the transformed world, drawn UNDER the cards so a curve
   disappears under the paper it touches. Geometry comes from
   src/client/edges.ts; everything here only decides how a thread looks.

   Stroke widths, dot radii and label sizes are written inline as
   screenPixels / zoom because the ancestor transform scales the whole layer:
   without that division a 1.6px thread would be 0.56px at the 35% framing floor. */
.skw-links {
  position: absolute; pointer-events: none; overflow: visible;
  transition: opacity .18s ease;
}
.skw-link-line {
  fill: none;
  stroke: color-mix(in srgb, var(--dsw-alias-label-tertiary) 70%, transparent);
  stroke-linecap: round;
  opacity: .5;
  transition: opacity .15s ease, stroke .15s ease;
}
.skw-link-dot { fill: var(--dsw-alias-label-tertiary); opacity: .45; }
/* The visible thread is 1.6px; the invisible one is 14px so it can be clicked.
   The root SVG is pointer-events:none and this path re-enables itself. */
.skw-link-hit { fill: none; stroke: transparent; pointer-events: stroke; cursor: pointer; }
.skw-link-hit:focus-visible { outline: none; }
.skw-link-hit:focus-visible ~ .skw-link-line { opacity: 1; stroke: var(--dsw-alias-brand-primary); }
.skw-link-label {
  fill: var(--dsw-alias-label-secondary);
  paint-order: stroke;
  stroke: var(--dsw-alias-bg-base);
  font-weight: 600;
  user-select: none; -webkit-user-select: none;
  pointer-events: none;
}
/* Density fallback for a busy graph: the threads stay visible but recede, and
   only the selected edge comes forward. */
.skw-links[data-density="dense"] .skw-link-line { opacity: .25; }
.skw-links[data-density="dense"] .skw-link-dot { opacity: .25; }
.skw-link[data-focus="true"] .skw-link-line { opacity: 1; stroke: var(--dsw-alias-brand-primary); }
.skw-link[data-focus="true"] .skw-link-dot { fill: var(--dsw-alias-brand-primary); opacity: 1; }
.skw-link[data-tone="related"] .skw-link-line {
  opacity: .95;
  stroke: color-mix(in srgb, var(--dsw-alias-brand-primary) 65%, var(--dsw-alias-label-tertiary));
}
.skw-link[data-tone="related"] .skw-link-dot { fill: var(--dsw-alias-brand-primary); opacity: .9; }
.skw-link[data-tone="dim"] .skw-link-line { opacity: .1; }
.skw-link[data-tone="dim"] .skw-link-dot { opacity: .1; }
/* A newly created edge draws in by fading its group in; existing edges never
   remount, so selecting or reloading does not replay it. */
@keyframes skw-link-in { from { opacity: 0; } }
.skw-link { animation: skw-link-in .18s ease-out; }
/* While a card is dragged its curve geometry is stale; fade the whole layer
   rather than letting a thread snap. */
.skw-world[data-links-faded="true"] .skw-links { opacity: .08; }
/* A soft halo at the wall's middle. Decorative only: it marks where the camera
   opens, and it is drawn under the cards so it never intercepts a pointer. */
.skw-origin-glow {
  position: absolute; width: 620px; height: 620px; margin: -310px 0 0 -310px;
  border-radius: 50%; pointer-events: none;
  background: radial-gradient(circle, color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, transparent) 0%, transparent 68%);
}
/* The canvas card.
   Performance note: transform must NEVER be transitioned here. The drag writes
   a new transform on every animation frame, and an active transition makes each
   write an animation target \u2014 the browser then interpolates toward it, so the
   card visibly lags the pointer by ~160ms and reads as sticky. Only the shadow
   and the drop shadow animate. */
.skw-canvas .skw-note {
  position: absolute; margin: 0; pointer-events: auto;
  cursor: grab; touch-action: none;
  /* One layer per card, promoted once. Toggling will-change on drag would
     itself cost a style recalculation on the press. */
  will-change: transform;
  transition: box-shadow .18s ease;
  /* The Host's tidy pass estimates card heights from text columns, so the
     rendered box has to honour the same budget: without a cap a long note grows
     past its estimate and the packing underneath it overlaps. The value mirrors
     MAX_CARD_HEIGHT in src/layout.ts. */
  overflow: hidden;
}
/* The card's height is written inline from the Host's own estimate, so the
   rendered box IS the box the packer collision-checked. These are only the
   fallback for a card rendered without that inline height. */
.skw-canvas .skw-note[data-width="sm"] { max-height: 236px; }
.skw-canvas .skw-note[data-width="md"] { max-height: 288px; }
.skw-canvas .skw-note[data-width="lg"] { max-height: 336px; }
/* With a fixed height the body must absorb the remainder and clip, rather than
   pushing the footer out of the card. */
.skw-canvas .skw-note .skw-note-body { min-height: 0; overflow: hidden; }
/* While dragging: no hover lift, no text selection, a lifted shadow, and no
   pointer events on the card's own children so the drag cannot be interrupted
   by a child capturing the pointer. Containment keeps the lifted card's paint
   out of the rest of the wall. */
.skw-canvas .skw-note[data-dragging="true"] {
  cursor: grabbing; z-index: 20;
  box-shadow: 0 6px 14px var(--dsw-alias-bg-mask-2), 0 34px 60px -16px var(--skw-note-glow);
  user-select: none; -webkit-user-select: none;
  contain: layout paint;
}
.skw-canvas .skw-note[data-dragging="true"] * { pointer-events: none; }
/* Arrival.
   A freshly created card has to be findable: it pops in and holds a ring for a
   beat, so "did my capture actually work" is answered by the wall itself instead
   of by counting cards. The animation is a scale on the card's own transform \u2014
   the same property the drag writes \u2014 so it must not be transitioned and must
   return to exactly the stored rotation. */
@keyframes skw-arrive {
  /* No overshoot past 1.
     A 4.5% bounce looked nice but it inflated the card's PAINTED box, and a card
     packed exactly on the reserve's edge then overlapped the capture field for
     ~200ms \u2014 a real, if brief, defect that also made the overlap assertion
     intermittent. Growing from .86 to exactly 1 keeps the pop and never exceeds
     the footprint the packer collision-checked. */
  0%   { opacity: 0; scale: .86; }
  60%  { opacity: 1; scale: .985; }
  100% { opacity: 1; scale: 1; }
}
@keyframes skw-arrive-ring {
  0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--skw-note-accent) 70%, transparent), 0 6px 18px -6px var(--skw-note-glow); }
  70%  { box-shadow: 0 0 0 9px color-mix(in srgb, var(--skw-note-accent) 0%, transparent), 0 6px 18px -6px var(--skw-note-glow); }
  100% { box-shadow: 0 1px 2px var(--dsw-alias-bg-mask-2), 0 6px 16px -8px var(--skw-note-glow); }
}
.skw-canvas .skw-note[data-arrived="true"] {
  z-index: 18;
  animation: skw-arrive .42s cubic-bezier(.2, .9, .25, 1) both, skw-arrive-ring .9s ease-out both;
  /* The ring needs room to draw outside the card's box. */
  overflow: visible;
}
@media (prefers-reduced-motion: reduce) {
  .skw-canvas .skw-note[data-arrived="true"] { animation: skw-arrive-ring .9s ease-out both; }
}

/* The hover lift belongs to the grid view only. On the canvas the card already
   has a stored position, and a translateY(-2px) here would fight the drag's
   own transform (the two rules would overwrite each other). */
.skw-canvas .skw-note:hover { box-shadow: 0 2px 4px var(--dsw-alias-bg-mask-2), 0 14px 28px -10px var(--skw-note-glow); }

/* Dense one-line-per-note index. */
.skw-list { display: flex; flex-direction: column; gap: 2px; }
.skw-row {
  display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px;
  padding: 4px 10px; border: 0; border-radius: 8px; background: transparent;
  color: var(--dsw-alias-label-primary); cursor: pointer; text-align: left;
}
.skw-row:hover { background: var(--dsw-alias-bg-layer-2); }
.skw-row:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-row[data-archived="true"] { opacity: .6; }
.skw-row .skw-spacer { flex: 1; }
.skw-row-link { font-size: 11px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.skw-row-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--skw-note-accent, var(--dsw-alias-brand-primary)); }
.skw-row-title { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 52%; }
.skw-row-tags { font-size: 11px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 34%; }
.skw-row-badge { color: var(--dsw-alias-brand-primary); font-size: 11px; }
.skw-row-time { font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.skw-row[data-color="yellow"]  { --skw-note-accent: #e0b53a; }
.skw-row[data-color="pink"]    { --skw-note-accent: #e78aa8; }
.skw-row[data-color="green"]   { --skw-note-accent: #55b874; }
.skw-row[data-color="blue"]    { --skw-note-accent: #5b9de0; }
.skw-row[data-color="purple"]  { --skw-note-accent: #9b81e0; }
.skw-row[data-color="orange"]  { --skw-note-accent: #e79a4e; }

/* The floating dock.
   One quiet strip across the bottom of the canvas. The wall gets the whole
   window, and the controls sit where the pointer already is after a drag.
   Design rules that came out of the "buttons overflow the background" report:
   - it is a SINGLE row that never wraps and never grows past the page;
   - groups are separated by hairlines instead of boxes, so it reads as one bar;
   - anything that is a mode rather than a frequent click moves into the menu, so
     the strip stays short at every window width. */
.skw-dock {
  position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 14;
  max-width: calc(100% - 28px); box-sizing: border-box;
  display: flex; align-items: center; gap: 6px;
  padding: 5px 6px 5px 6px; border-radius: 15px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
  box-shadow: 0 10px 30px -8px var(--dsw-alias-bg-mask-2), 0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) inset;
  flex-wrap: nowrap; justify-content: center; white-space: nowrap;
}
/* A hairline between groups. Softer than a border on every group, which made the
   dock look like three boxes glued together. */
.skw-dock-divider { width: 1px; height: 18px; flex: none; background: var(--dsw-alias-border-l1); }
.skw-dock .skw-search-wrap { position: relative; flex: 0 1 168px; min-width: 84px; display: flex; align-items: center; }
.skw-search-icon { position: absolute; left: 8px; display: flex; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.skw-search {
  width: 100%; height: 28px; padding: 0 8px 0 26px; border: 1px solid transparent; border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-size: 12.5px;
  transition: border-color .12s ease, background .12s ease;
}
.skw-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-search:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-1); }
/* Chips: one row of quiet pills, the active one filled. */
.skw-seg { display: inline-flex; gap: 2px; flex: none; }
.skw-seg button {
  height: 28px; min-width: 28px; padding: 0 8px; border: 0; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
  font-size: 12px; line-height: 1; display: inline-flex; align-items: center; justify-content: center;
  transition: background .12s ease, color .12s ease;
}
.skw-seg button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-seg button[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); font-weight: 550; }
.skw-seg button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-seg-icons button { width: 30px; padding: 0; }
.skw-count {
  font-size: 11px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums;
  white-space: nowrap; padding: 0 2px;
}
.skw-dock-zoom { display: flex; align-items: center; gap: 0; flex: none; }
.skw-camera-btn {
  width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 14px; line-height: 1;
}
.skw-camera-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-btn[data-on="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-btn[disabled] { opacity: .38; cursor: default; background: transparent; }
.skw-camera-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The zoom readout is also the reset button: the number is the most obvious
   place to click when the view is wrong, and a separate \u2316 icon was one more
   glyph in a row that had too many. */
.skw-camera-value {
  min-width: 40px; height: 28px; padding: 0 4px; border: 0; border-radius: 8px; background: transparent;
  text-align: center; font-size: 11px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums; cursor: pointer;
}
.skw-camera-value:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-camera-value:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The one filled control: creating a note is the primary action. */
.skw-dock-new {
  width: 30px; height: 30px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 50%; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground); cursor: pointer;
  font-size: 18px; line-height: 1; font-weight: 400; padding: 0 0 2px;
  transition: transform .12s ease, filter .12s ease;
}
.skw-dock-new:hover { filter: brightness(1.08); transform: scale(1.06); }
.skw-dock-new:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.skw-dock-new[disabled] { opacity: .5; cursor: default; transform: none; }

/* The dock's overflow menu.
   Opens upward out of the dock, because the dock sits on the bottom edge. */
.skw-menu-wrap { position: relative; flex: none; display: flex; }
.skw-menu {
  position: absolute; bottom: calc(100% + 8px); right: 0; z-index: 20;
  min-width: 172px; padding: 5px;
  display: flex; flex-direction: column; gap: 1px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 14px 34px -10px var(--dsw-alias-bg-mask-3), 0 1px 0 color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent) inset;
}
.skw-menu-label { padding: 4px 8px 2px; font-size: 10.5px; letter-spacing: .4px; text-transform: uppercase; color: var(--dsw-alias-label-tertiary); }
.skw-menu button {
  display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 8px;
  border: 0; border-radius: 7px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 12.5px; text-align: left; white-space: nowrap;
}
.skw-menu button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.skw-menu button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }
.skw-menu button[data-on="true"] { color: var(--dsw-alias-label-primary); font-weight: 550; }
.skw-menu button[disabled] { opacity: .45; cursor: default; }
.skw-menu-tick { width: 12px; flex: none; color: var(--dsw-alias-brand-primary); font-size: 11px; }
.skw-menu-rule { height: 1px; margin: 4px 6px; background: var(--dsw-alias-border-l1); }
.skw-menu-danger { color: var(--dsw-alias-state-error-primary) !important; }
.skw-menu-danger:hover { background: var(--dsw-alias-state-error-secondary) !important; color: var(--dsw-alias-label-primary-foreground) !important; }

/* The wall's centrepiece: greeting, tally and quick capture.
   Screen space, not world space, so it stays put when the wall pans or zooms.
   The wrapper ignores the pointer (the paper behind it stays draggable) and only
   the field itself takes input. */
.skw-centre {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(560px, calc(100% - 48px)); z-index: 10;
  display: flex; flex-direction: column; align-items: center; gap: 8px;
  pointer-events: none; text-align: center;
  /* A soft plate under the block.
     The reserve keeps cards out of a rectangle, but a card can still sit just
     outside its edge, and bare paper behind a floating capture field made the
     field look like it was hovering over text. The plate is a feathered radial
     wash rather than a solid panel, so the wall still reads as one surface. */
  padding: 22px 26px 26px;
}
.skw-centre::before {
  content: ""; position: absolute; inset: -28px -40px; z-index: -1; pointer-events: none;
  border-radius: 50%;
  background: radial-gradient(ellipse at center,
    color-mix(in srgb, var(--dsw-alias-bg-base) 96%, transparent) 0%,
    color-mix(in srgb, var(--dsw-alias-bg-base) 88%, transparent) 46%,
    color-mix(in srgb, var(--dsw-alias-bg-base) 0%, transparent) 72%);
}
.skw-centre-hello {
  margin: 0; font-size: 21px; line-height: 30px; font-weight: 650; letter-spacing: -.3px;
  color: var(--dsw-alias-label-primary);
}
.skw-centre-tally {
  margin: 0 0 6px; font-size: 12.5px; line-height: 19px; color: var(--dsw-alias-label-tertiary);
  font-variant-numeric: tabular-nums;
}
.skw-capture {
  pointer-events: auto; width: 100%; display: flex; align-items: center; gap: 8px;
  padding: 8px 8px 8px 14px; border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 92%, transparent);
  backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
  box-shadow: 0 8px 24px var(--dsw-alias-bg-mask-2);
  transition: border-color .14s ease, box-shadow .14s ease;
}
.skw-capture:focus-within {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, var(--dsw-alias-border-l2));
  box-shadow: 0 8px 24px var(--dsw-alias-bg-mask-2), 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, transparent);
}
.skw-capture-icon { flex: none; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 1; }
.skw-capture-input {
  flex: 1; min-width: 0; height: 26px; border: 0; background: transparent;
  color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 26px;
}
.skw-capture-input:focus-visible { outline: none; }
.skw-capture-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-capture-go {
  width: 30px; height: 30px; flex: none; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 9px; background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-label-primary-foreground); cursor: pointer; font-size: 13px; line-height: 1;
}
.skw-capture-go[disabled] { opacity: .35; cursor: default; }
.skw-capture-go:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }

.skw-empty { margin: 64px auto 0; max-width: 380px; text-align: center; color: var(--dsw-alias-label-secondary); }
.skw-empty p { margin: 0 0 14px; font-size: 13px; }
.skw-empty-icon { font-size: 30px; line-height: 1; display: block; margin-bottom: 12px; opacity: .65; }

.skw-note {
  position: relative; display: flex; flex-direction: column; gap: 4px;
  /* Natural height, no min-height: an empty-ish note stays a small card. */
  padding: 9px 12px 11px;
  border-radius: 12px;
  border: 1px solid var(--skw-note-edge);
  background: var(--skw-note-bg);
  color: var(--skw-note-ink);
  /* A soft tinted drop shadow picks up the note's own color, which is what
     makes the wall read as paper rather than as flat rectangles. */
  box-shadow: 0 1px 2px var(--dsw-alias-bg-mask-2), 0 6px 16px -8px var(--skw-note-glow);
  cursor: default;
  transition: box-shadow .18s ease, transform .18s ease, opacity .18s ease, filter .18s ease;
  break-inside: avoid; -webkit-column-break-inside: avoid;
  margin: 0 0 14px;
}
.skw-note:hover { box-shadow: 0 2px 4px var(--dsw-alias-bg-mask-2), 0 14px 28px -10px var(--skw-note-glow); }
/* The lift is a grid-view affordance; on the canvas the card's transform is
   owned by its placement and the drag, so it must not be overridden here. */
.skw-grid .skw-note:hover { transform: translateY(-2px); }
.skw-note:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.skw-note[data-archived="true"] { opacity: .68; }
/* Pinned notes get a colored left rail instead of just a heavier shadow, so
   "pinned" is legible at a glance across the wall. */
.skw-note[data-pinned="true"]::before { content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 0 3px 3px 0; background: var(--skw-note-accent); }
/* Selection on the canvas: a ring for the selected card, a quieter ring for its
   one-hop neighbours, and a wash-out for everything else. The outlines sit
   outside the rounded border, so they never cover the note's own text. */
.skw-canvas .skw-note[data-tone="related"] {
  outline: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, transparent);
  outline-offset: 2px;
}
.skw-canvas .skw-note[data-tone="focus"] {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.skw-canvas .skw-note[data-tone="dim"] {
  opacity: .3;
  filter: saturate(.6);
}
/* Two rows: the action bar owns the top-right line, the title owns a full-width
   line below it. Keeping them separate means a long title wraps only on its own
   width, and the action bar reserves its height so hover never reflows text. */
.skw-note-bar { display: flex; align-items: center; gap: 6px; min-height: 17px; margin: -3px -4px -5px 0; }
.skw-note-bar .skw-spacer { flex: 1; }
/* A small color dot marks the note's palette at a glance; the action buttons
   sit beside it on the same top row. */
.skw-note-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--skw-note-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--skw-note-accent) 16%, transparent); }
.skw-note-head { display: flex; align-items: flex-start; gap: 6px; }
.skw-note-title { font-size: 13px; line-height: 19px; font-weight: 650; letter-spacing: -.1px; overflow-wrap: anywhere; }
.skw-note-body { margin: 0; overflow-wrap: anywhere; font-size: 13px; line-height: 20px; flex: 1; color: var(--skw-note-ink); opacity: .92; }
/* Clamp the rendered Markdown block, not a plain string: display:-webkit-box
   on the wrapper clips every child, so a long note stays a card and not a page. */
.skw-note-body.is-clamped { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; -webkit-line-clamp: 12; }
/* Clamp per width preset so the body ends on a whole line instead of being cut
   mid-glyph by the card's own max-height. The numbers are what fits under the
   budget once the action bar, title, tags and footer have taken their share. */
.skw-note[data-width="sm"] .skw-note-body.is-clamped { -webkit-line-clamp: 5; }
.skw-note[data-width="md"] .skw-note-body.is-clamped { -webkit-line-clamp: 8; }
.skw-note[data-width="lg"] .skw-note-body.is-clamped { -webkit-line-clamp: 11; }
.skw-note-tags { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 1px; }
/* Tags read as real labels: a tinted pill with the note's accent, not a grey
   block. */
.skw-tag { padding: 0 7px; height: 19px; line-height: 19px; border-radius: 999px; font-size: 11px; font-weight: 500; letter-spacing: .1px; background: color-mix(in srgb, var(--skw-note-accent) 22%, transparent); color: var(--skw-note-ink); }
.skw-note-links { font-size: 10.5px; line-height: 14px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.skw-note-foot { display: flex; align-items: center; gap: 5px; font-size: 11px; line-height: 16px; color: var(--skw-note-ink); opacity: .58; margin-top: 2px; }
.skw-note-foot .skw-spacer { flex: 1; }
.skw-note-badge { display: inline-flex; align-items: center; gap: 3px; padding: 0 6px; height: 17px; border-radius: 999px; background: color-mix(in srgb, var(--skw-note-accent) 26%, transparent); font-weight: 550; opacity: 1; }
/* A note whose frontmatter could not be read stays visible with defaults, so the
   card has to WARN. The app's own error colour makes it read as a fault rather
   than as another decorative badge. */
.skw-note-badge[data-warn="true"] { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 20%, transparent); color: var(--skw-note-ink); font-weight: 600; }
/* In-flow, never absolute: the buttons can no longer sit on top of the text.
   They fade in on hover/focus for calm cards, and stay visible where hover is
   not a thing (touch/coarse pointers) so the actions remain reachable. */
.skw-note-tools { display: flex; flex: none; gap: 1px; opacity: 0; transition: opacity .12s ease; }
.skw-note:hover .skw-note-tools, .skw-note:focus-within .skw-note-tools { opacity: 1; }
@media (hover: none) { .skw-note-tools { opacity: 1; } }
/* Compact controls: 18px, so four of them take a small corner of the bar and
   never squeeze the title row. */
.skw-icon-btn { width: 19px; height: 19px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--skw-note-ink); opacity: .55; cursor: pointer; font-size: 11px; line-height: 1; transition: background .12s ease, opacity .12s ease; }
.skw-icon-btn:hover { opacity: 1; background: color-mix(in srgb, var(--skw-note-ink) 14%, transparent); }
.skw-icon-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; opacity: 1; }
.skw-icon-btn[data-on="true"] { opacity: 1; color: var(--skw-note-accent-ink); }
.skw-pin { flex: none; font-size: 11px; line-height: 1; }

/* Rendered Markdown.
   Sized in em so it follows the card's own font size at every width preset,
   and kept quiet: headings are one step up, not a document outline. The ONE
   concession is the heading indent below \u2014 with six levels and a card-sized
   type scale, indentation is the only cue that survives.

   The palette is a MIDDLE LAYER declared on .skw-md itself, because that one
   element is rendered on two surfaces: inside a note card, and inside the
   composer's neutral preview pane, which is NOT a .skw-note. A note's own
   --skw-note-* variables exist only on .skw-note, so a .skw-md-* rule that read
   them directly resolved to nothing in the preview pane \u2014 and every color-mix()
   built on that empty variable was an invalid declaration there, which is why
   the preview lost its code chip, quote rail, rule and table borders. Routing
   every rule through --skw-md-* fixes that at the source.

   The defaults are the shell's own label/brand tokens, so a .skw-md on a neutral
   surface is readable with no extra rule. A note card re-points the layer at its
   own palette below. The fallback inside each var() is the last resort for a
   .skw-md rendered outside the sheet entirely. */
.skw-md {
  font-size: inherit; line-height: inherit;
  --skw-md-ink: var(--dsw-alias-label-primary);
  --skw-md-accent: var(--dsw-alias-brand-primary);
  --skw-md-accent-ink: var(--dsw-alias-brand-primary);
}
/* A note card re-points the middle layer at its own palette, so a card's
   Markdown keeps exactly the colors it had when the rules read --skw-note-*
   directly. This MUST be a descendant rule and not a line inside the twelve
   .skw-note[data-color] palette rules: a custom property declared on .skw-md
   beats an inherited value from its ancestor, so a note-level
   --skw-md-ink: var(--skw-note-ink) would be shadowed by the default above and
   change nothing. This selector's specificity is what wins.
   Dark mode needs no extra rule: the palette rules already restate --skw-note-*
   under body[data-ds-dark-theme], and this mapping inherits. */
.skw-note .skw-md {
  --skw-md-ink: var(--skw-note-ink);
  --skw-md-accent: var(--skw-note-accent);
  --skw-md-accent-ink: var(--skw-note-accent-ink);
}
.skw-md[data-compact="true"] > *:first-child { margin-top: 0; }
.skw-md[data-compact="true"] > *:last-child { margin-bottom: 0; }
.skw-md .skw-md-p { margin: 0 0 .5em; }
.skw-md .skw-md-p:last-child { margin-bottom: 0; }
/* Space ABOVE a heading is what separates one section from the block before it,
   and it grows with the level so depth reads vertically as well as by indent.
   Space BELOW stays small on purpose: a heading belongs to the content it
   introduces, so it sits closer to its first paragraph than to the section
   above. Measured on a 13px card body: 14.6/4.4px at level 1 down to 8.1/3.9px
   at level 6, against 6.5/4.5px for every level before this change. */
.skw-md .skw-md-heading { margin: .55em 0 .3em; font-weight: 650; line-height: 1.4; letter-spacing: -.1px; }
.skw-md .skw-md-heading[data-level="1"] { margin-top: 1em; }
.skw-md .skw-md-heading[data-level="2"] { margin-top: .88em; }
.skw-md .skw-md-heading[data-level="3"] { margin-top: .8em; }
.skw-md .skw-md-heading[data-level="4"] { margin-top: .72em; }
.skw-md .skw-md-heading[data-level="5"] { margin-top: .66em; }
.skw-md .skw-md-heading[data-level="6"] { margin-top: .62em; }
/* Only the outline's FIRST heading sits flush with the card's top edge.
   The previous rule was a bare ".skw-md .skw-md-heading:first-child" reset, and
   it stopped working when the outline grouped blocks into sections: a heading is
   the first child of its OWN section, so EVERY heading matched and lost its top
   margin \u2014 which is why all six levels were separated from the text above by
   nothing but the previous paragraph's margin. */
.skw-md > .skw-md-section:first-child > .skw-md-heading:first-child,
.skw-md > .skw-md-heading:first-child { margin-top: 0; }
.skw-md h3.skw-md-heading { font-size: 1.12em; }
.skw-md h4.skw-md-heading { font-size: 1.04em; }
.skw-md h5.skw-md-heading, .skw-md h6.skw-md-heading { font-size: 1em; }
/* A heading's LEVEL is visible as an outline step, and the step is carried by
   the SECTION, not by the heading's own line: everything that belongs under a
   heading \u2014 the paragraph, the nested list, the quote, the code block, and any
   deeper heading \u2014 lives inside that section, so the indent continues instead of
   collapsing back to the card edge on the next line. In a card the type scale
   runs out of room (the tags are capped at h6, so levels 4-6 all render as h6);
   indentation is the cue that survives. data-indent is the number of steps this
   section adds over its PARENT, which makes nested sections sum to the level the
   writer typed even when levels are skipped. padding (not margin or text-indent)
   so a wrapped line keeps the step and a block's background stays at the card
   edge. Level 1 is the outline's left margin, so it does not move. The step is
   in em so it follows the card's font size, and .7em keeps the deepest level
   inside a sm card's text column. */
.skw-md .skw-md-section[data-indent="1"] { padding-left: .7em; }
.skw-md .skw-md-section[data-indent="2"] { padding-left: 1.4em; }
.skw-md .skw-md-section[data-indent="3"] { padding-left: 2.1em; }
.skw-md .skw-md-section[data-indent="4"] { padding-left: 2.8em; }
.skw-md .skw-md-section[data-indent="5"] { padding-left: 3.5em; }
.skw-md .skw-md-list { margin: .35em 0 .55em; padding-left: 1.15em; }
.skw-md .skw-md-list li { margin: .12em 0; }
.skw-md .skw-md-list li::marker { color: var(--skw-md-accent-ink, currentColor); }
.skw-md .skw-md-pre {
  margin: .45em 0; padding: 7px 9px; border-radius: 7px; overflow: auto;
  background: color-mix(in srgb, var(--skw-md-ink, currentColor) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 14%, transparent);
  font-size: .92em; line-height: 1.45; max-height: 180px;
}
.skw-md .skw-md-pre code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; tab-size: 2; }
.skw-md .skw-md-code {
  padding: .08em .34em; border-radius: 4px; font-size: .94em;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: color-mix(in srgb, var(--skw-md-ink, currentColor) 11%, transparent);
}
.skw-md .skw-md-quote {
  margin: .4em 0; padding: .1em 0 .1em .7em;
  border-left: 2px solid var(--skw-md-accent, currentColor);
  color: color-mix(in srgb, var(--skw-md-ink, currentColor) 82%, transparent);
}
.skw-md .skw-md-rule { margin: .6em 0; border: 0; border-top: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 22%, transparent); }
.skw-md .skw-md-link { color: var(--skw-md-accent-ink, currentColor); text-decoration: underline; text-underline-offset: 2px; }
.skw-md .skw-md-link:hover { text-decoration-thickness: 2px; }
.skw-md .skw-md-table { margin: .45em 0; border-collapse: collapse; width: 100%; font-size: .94em; }
.skw-md .skw-md-table th, .skw-md .skw-md-table td {
  padding: 3px 6px; border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 18%, transparent); text-align: left;
}
.skw-md .skw-md-table th { background: color-mix(in srgb, var(--skw-md-ink, currentColor) 7%, transparent); font-weight: 600; }
.skw-md .skw-md-task { display: inline-flex; align-items: baseline; gap: 5px; }
.skw-md .skw-md-box {
  display: inline-flex; align-items: center; justify-content: center;
  width: 12px; height: 12px; flex: none; border-radius: 3px; font-size: 9px; line-height: 1;
  border: 1px solid color-mix(in srgb, var(--skw-md-ink, currentColor) 40%, transparent);
}
.skw-md .skw-md-task[data-checked="true"] .skw-md-box { background: var(--skw-md-accent, currentColor); border-color: transparent; color: var(--skw-md-accent-ink, currentColor); }
.skw-md .skw-md-task[data-checked="true"] { opacity: .78; }

/* Composer preview pane: the same Markdown on a neutral sheet instead of a note.
   It needs NO palette overrides of its own: .skw-md above already resolves the
   middle layer to the theme tokens here (there is no .skw-note ancestor to
   supply --skw-note-*), so every .skw-md-* rule renders on both surfaces from
   one definition instead of a per-surface patch list. */
.skw-preview-box {
  min-height: 132px; max-height: 42vh; overflow: auto; padding: 9px 11px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font-size: 13px; line-height: 20px;
}
.skw-preview-empty { margin: 0; color: var(--dsw-alias-label-tertiary); }
/* The sheet's reader: an existing note opens in this state (see the Composer
   component in view.tsx), so the title is text rather than an input and the tags
   are one muted line rather than pills \u2014 the pill palette is declared on
   .skw-note, which a sheet is not. */
.skw-sheet-read-title { margin: 0; font-size: 15px; line-height: 1.3; font-weight: 650; letter-spacing: -.1px; overflow-wrap: anywhere; }
.skw-sheet-read-tags { margin: 0; font-size: 11.5px; line-height: 1.4; color: var(--dsw-alias-label-tertiary); overflow-wrap: anywhere; }
.skw-sheet-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
/* The composer's relation block: a quiet strip of linked-note chips with a
   direct way to add one. It is available in both reader and writer states, so a
   note can be related while only reading it. */
.skw-related { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l2); }
.skw-related-head { display: flex; align-items: center; gap: 8px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.skw-related-add { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); font-size: 11.5px; cursor: pointer; }
.skw-related-add:disabled { opacity: .5; cursor: default; }
.skw-related-empty { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.skw-related-list { display: flex; flex-wrap: wrap; gap: 6px; }
.skw-related-chip {
  display: inline-flex; align-items: center; gap: 4px; max-width: 100%;
  padding: 2px 4px 2px 8px; border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1);
}
.skw-related-open {
  max-width: 190px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-label-primary);
  font-size: 12px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.skw-related-open:hover { text-decoration: underline; }
.skw-related-label { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.skw-related-remove { padding: 0 2px; border: 0; background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 14px; line-height: 1; cursor: pointer; }
.skw-related-remove:hover { color: var(--dsw-alias-state-error-primary); }
.skw-sheet-row .skw-spacer { flex: 1; }
.skw-sizes { display: inline-flex; gap: 2px; }
.skw-size {
  height: 22px; min-width: 26px; padding: 0 8px; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary);
  cursor: pointer; font-size: 11.5px;
}
.skw-size:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l3); }
.skw-size[data-on="true"] { background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base); border-color: transparent; }
.skw-size:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The view switch is a small segment of its own, visually separated from the
   filter chips because it changes the whole surface rather than a subset. */
.skw-view-seg { border-left: 1px solid var(--dsw-alias-border-l2); padding-left: 10px; margin-left: 2px; }

/* Pastel palettes.
   Each note color defines five variables instead of one flat background, so the
   card, its edge, its accent (dot/rail/tags) and its tinted shadow all derive
   from the same hue. accent-ink is the readable text color for accents that
   sit on the paper. Dark mode restates every group: a single shared hex would
   either glow or go muddy on the dark shell. */
.skw-note[data-color="yellow"] {
  --skw-note-bg: #fdf7dc; --skw-note-edge: #ecdc9e; --skw-note-ink: #4a3d12;
  --skw-note-accent: #e0b53a; --skw-note-accent-ink: #8a6a0d; --skw-note-glow: #e8c86055;
}
.skw-note[data-color="pink"] {
  --skw-note-bg: #fde9ef; --skw-note-edge: #f2c9d6; --skw-note-ink: #5a2437;
  --skw-note-accent: #e78aa8; --skw-note-accent-ink: #a33d63; --skw-note-glow: #ef9ab855;
}
.skw-note[data-color="green"] {
  --skw-note-bg: #e7f6ea; --skw-note-edge: #c3e5cd; --skw-note-ink: #1d3f27;
  --skw-note-accent: #55b874; --skw-note-accent-ink: #2c7a47; --skw-note-glow: #6cc48c55;
}
.skw-note[data-color="blue"] {
  --skw-note-bg: #e6f1fd; --skw-note-edge: #c2daf1; --skw-note-ink: #1b3550;
  --skw-note-accent: #5b9de0; --skw-note-accent-ink: #2b6599; --skw-note-glow: #6ba5e055;
}
.skw-note[data-color="purple"] {
  --skw-note-bg: #efe9fd; --skw-note-edge: #d6c9f2; --skw-note-ink: #36264f;
  --skw-note-accent: #9b81e0; --skw-note-accent-ink: #5f3fa8; --skw-note-glow: #a68ee055;
}
.skw-note[data-color="orange"] {
  --skw-note-bg: #fdeee0; --skw-note-edge: #f1d3b4; --skw-note-ink: #4f2d12;
  --skw-note-accent: #e79a4e; --skw-note-accent-ink: #a45c16; --skw-note-glow: #edaa6a55;
}

body[data-ds-dark-theme] .skw-note[data-color="yellow"] {
  --skw-note-bg: #3d3822; --skw-note-edge: #524a2c; --skw-note-ink: #f2e8c6;
  --skw-note-accent: #e8c968; --skw-note-accent-ink: #f3dd9e; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="pink"] {
  --skw-note-bg: #3f2630; --skw-note-edge: #55323f; --skw-note-ink: #f7dee6;
  --skw-note-accent: #e78aa8; --skw-note-accent-ink: #f6bccd; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="green"] {
  --skw-note-bg: #203a29; --skw-note-edge: #2d5038; --skw-note-ink: #d8f0de;
  --skw-note-accent: #6cc48c; --skw-note-accent-ink: #a9e2bd; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="blue"] {
  --skw-note-bg: #1f3346; --skw-note-edge: #2b475f; --skw-note-ink: #d6e8fa;
  --skw-note-accent: #6ba5e0; --skw-note-accent-ink: #a8cdf0; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="purple"] {
  --skw-note-bg: #2f2846; --skw-note-edge: #41365c; --skw-note-ink: #e3dbf7;
  --skw-note-accent: #a68ee0; --skw-note-accent-ink: #c8b6f0; --skw-note-glow: #00000055;
}
body[data-ds-dark-theme] .skw-note[data-color="orange"] {
  --skw-note-bg: #3f2e1c; --skw-note-edge: #55402a; --skw-note-ink: #f7e0c9;
  --skw-note-accent: #e79a4e; --skw-note-accent-ink: #f4bd8c; --skw-note-glow: #00000055;
}

/* Composer sheet */
.skw-scrim { position: fixed; inset: 0; background: var(--dsw-alias-bg-mask-2); display: flex; align-items: center; justify-content: center; padding: 24px; z-index: 40; }
.skw-sheet { position: relative; width: min(560px, 100%); max-height: 86vh; display: flex; flex-direction: column; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); box-shadow: 0 12px 40px var(--dsw-alias-bg-mask-3); overflow: hidden; }
/* The composer sheet: large by default and sized by the user. These are the
   FALLBACKS only \u2014 the hook writes an explicit width/height inline, already
   clamped to the current window. They matter for the one frame before the
   client script runs, and for a user whose stored size has no viewport to fit.
   The 48px is SHEET_MARGIN * 2 (24px per side): if the two ever disagree, this
   max-height silently caps the sheet below the size the hook thinks it has,
   which shows up as the last few pixels of a downward drag doing nothing. It
   must stay in step with sheet-size.ts. */
.skw-sheet-composer { width: min(880px, 100%); height: min(680px, calc(100vh - 48px)); max-height: calc(100vh - 48px); }
/* Fill mode: the sheet's own fields keep their natural height and the editor
   takes everything left, so a taller sheet means MORE VISIBLE TEXT rather than
   more empty sheet. */
.skw-sheet-body[data-fill="true"] { flex: 1 1 auto; min-height: 0; overflow: auto; }
.skw-sheet-body[data-fill="true"] > .skw-input,
.skw-sheet-body[data-fill="true"] > .skw-sheet-row { flex: 0 0 auto; }
.skw-preview-fill { flex: 1 1 auto; min-height: 96px; max-height: none; }
/* A hint exposed to assistive technology only: a title attribute is not an
   accessible description, so the keyboard contract lives in real DOM text. */
.skw-sr-only {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
/* The resize grip: a 22px corner, reachable by pointer, keyboard and double
   click. touch-action: none is what lets a touch drag resize instead of
   scrolling the page behind the scrim. */
.skw-sheet-grip {
  position: absolute; right: 2px; bottom: 2px; width: 22px; height: 22px;
  display: flex; align-items: center; justify-content: center;
  color: var(--dsw-alias-label-tertiary); cursor: nwse-resize;
  touch-action: none; border-radius: 4px; user-select: none;
}
.skw-sheet-grip:hover { color: var(--dsw-alias-label-secondary); }
.skw-sheet-grip:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; color: var(--dsw-alias-label-primary); }
/* The footer's buttons must never sit under the grip: the grip is 22px wide at
   right: 2px, so it occupies the rightmost 24px and 30px leaves 6px of air.
   Change the grip's size and this number together. */
.skw-sheet-composer .skw-sheet-foot { padding-right: 30px; }
.skw-sheet-head { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-weight: 600; }
.skw-sheet-body { padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; overflow: auto; }
.skw-input, .skw-textarea { width: 100%; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 7px 10px; }
.skw-input:focus-visible, .skw-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-textarea { min-height: 132px; resize: vertical; line-height: 19px; }
.skw-swatches { display: flex; gap: 6px; align-items: center; }
.skw-swatch { width: 22px; height: 22px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; padding: 0; }
.skw-swatch[data-on="true"] { border-color: var(--dsw-alias-label-primary); }
.skw-sheet-foot { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.skw-sheet-foot .skw-spacer { flex: 1; }
.skw-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.skw-error { margin: 0; padding: 6px 16px; font-size: 12px; color: var(--dsw-alias-state-error-primary); }

/* Association creation and selection actions.
   The handle is inside the card because the canvas card clips overflow; it is
   revealed on hover/focus for pointers and kept visible where hover does not
   exist. The dashed path is written imperatively by the pointer loop. */
.skw-link-handle {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 22px; height: 22px; display: inline-flex; align-items: center; justify-content: center;
  padding: 0; border: 1px solid transparent; border-radius: 50%;
  background: color-mix(in srgb, var(--skw-note-bg) 82%, transparent);
  color: var(--skw-note-ink); opacity: .32; cursor: grab; z-index: 2;
  transition: opacity .15s ease, background .15s ease;
  touch-action: none;
}
.skw-note:hover .skw-link-handle,
.skw-note:focus-within .skw-link-handle { opacity: 1; }
.skw-link-handle:hover { background: var(--skw-note-bg); }
.skw-link-handle:focus-visible { opacity: 1; outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
@media (hover: none) { .skw-link-handle { opacity: .75; } }
.skw-canvas[data-linking="true"] { cursor: crosshair; }
.skw-canvas[data-linking="true"] .skw-note { cursor: crosshair; }
/* Link mode: the whole card is the connector, so the whole card gets the
   crosshair and the handle is always readable. Without the mode the handle is
   faint but present \u2014 hiding it completely made the drag gesture undiscoverable. */
.skw-canvas[data-link-mode="true"] { cursor: crosshair; }
.skw-canvas[data-link-mode="true"] .skw-note { cursor: crosshair; }
.skw-canvas[data-link-mode="true"] .skw-link-handle { opacity: 1; }
.skw-dock-link[data-on="true"] {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent);
  color: var(--dsw-alias-brand-primary);
}
/* The mode's instruction sits above the dock, out of the cards' way, and is a
   status rather than a dialog: it never takes focus. Its Exit button does. */
.skw-link-mode-hint {
  position: absolute; left: 50%; bottom: 64px; transform: translateX(-50%); z-index: 15;
  display: flex; align-items: center; gap: 8px; max-width: calc(100% - 32px);
  padding: 5px 6px 5px 12px; border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 94%, transparent);
  backdrop-filter: blur(16px) saturate(1.4); -webkit-backdrop-filter: blur(16px) saturate(1.4);
  box-shadow: 0 10px 30px -8px var(--dsw-alias-bg-mask-2);
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px;
  white-space: nowrap; pointer-events: none;
}
.skw-link-mode-hint span { overflow: hidden; text-overflow: ellipsis; }
.skw-link-mode-hint button {
  flex: none; height: 22px; padding: 0 9px; border: 1px solid transparent;
  border-radius: 999px; background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer;
  pointer-events: auto;
}
.skw-link-mode-hint button:hover { color: var(--dsw-alias-label-primary); }
.skw-link-mode-hint button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-canvas .skw-note[data-link-target="true"] {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.skw-link-pending {
  position: absolute; pointer-events: none; overflow: visible;
  display: none;
}
.skw-link-pending .skw-link-line {
  stroke: var(--dsw-alias-brand-primary); opacity: .8;
  stroke-linecap: round; pointer-events: none;
}
/* The contextual "Disconnect" pill in the dock appears only while an edge is
   selected, so it never competes with the everyday controls. */
.skw-dock-disconnect {
  height: 28px; padding: 0 10px; flex: none;
  border: 1px solid transparent; border-radius: 999px;
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
  color: var(--dsw-alias-state-error-primary); cursor: pointer;
  font-size: 12px; font-weight: 550; white-space: nowrap;
}
.skw-dock-disconnect:hover { background: var(--dsw-alias-state-error-secondary); color: var(--dsw-alias-label-primary-foreground); }
.skw-dock-disconnect:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* The link picker: a compact searchable list inside the shared sheet shell. */
.skw-picker { width: min(460px, 100%); max-height: min(560px, calc(100vh - 64px)); }
.skw-picker .skw-sheet-body { overflow: hidden; }
.skw-picker-list { display: flex; flex-direction: column; gap: 2px; overflow: auto; max-height: 340px; padding: 2px; }
.skw-picker-item {
  width: 100%; display: flex; align-items: center; gap: 10px; text-align: left;
  padding: 8px 10px; border: 1px solid transparent; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer;
}
.skw-picker-item:hover { background: var(--dsw-alias-bg-layer-2); }
.skw-picker-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-picker-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.skw-picker-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.skw-picker-title { font-size: 13px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skw-picker-tags { font-size: 11px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.skw-picker-empty { margin: 14px 0; text-align: center; color: var(--dsw-alias-label-tertiary); }

/* Reduced motion: the wall uses movement to communicate (arrival, hover lift,
   dim transitions, the pending rubber band). None of it is required to use the
   feature, so a user who asked for less motion gets the final state directly. */
@media (prefers-reduced-motion: reduce) {
  .skw-note, .skw-note-links, .skw-links, .skw-link, .skw-link-line, .skw-link-dot,
  .skw-btn, .skw-capture-go, .skw-related-chip, .skw-link-handle {
    transition: none !important;
    animation: none !important;
  }
  .skw-canvas .skw-note[data-arrived="true"] { animation: none !important; }
}

/* Sidebar glyph */
.skw-glyph { display: block; }
`;
var SWATCHES = [
  { key: "yellow", css: "#f7d774" },
  { key: "pink", css: "#f5b8c8" },
  { key: "green", css: "#a8d8b0" },
  { key: "blue", css: "#a8cdf0" },
  { key: "purple", css: "#c3b3ee" },
  { key: "orange", css: "#f3b98a" }
];

// src/client/link-picker.tsx
var import_jsx_runtime3 = require("react/jsx-runtime");
function colorOf(note) {
  return SWATCHES.find((swatch) => swatch.key === note.color)?.css ?? SWATCHES[0].css;
}
function LinkPicker({ source, notes, t, onPick, onClose }) {
  const [query, setQuery] = (0, import_react2.useState)("");
  const searchRef = (0, import_react2.useRef)(null);
  const initialFocus = (0, import_react2.useRef)(typeof document === "undefined" ? null : document.activeElement);
  const visible = (0, import_react2.useMemo)(() => {
    const needle = query.trim().toLowerCase();
    const candidates = notes.filter((note) => note.id !== source.id);
    if (needle === "") return candidates;
    return candidates.filter((note) => {
      return `${note.title} ${note.body} ${note.tags.join(" ")}`.toLowerCase().includes(needle);
    });
  }, [notes, query, source.id]);
  (0, import_react2.useEffect)(() => {
    searchRef.current?.focus();
    const previous = initialFocus.current;
    return () => {
      if (previous instanceof HTMLElement && typeof previous.focus === "function") previous.focus();
    };
  }, []);
  const pickFirst = () => {
    const first = visible[0];
    if (first !== void 0) onPick(first);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
    "div",
    {
      className: "skw-scrim",
      role: "presentation",
      onMouseDown: (event) => {
        if (event.target === event.currentTarget) onClose();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
        "div",
        {
          className: "skw-sheet skw-picker",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": t("linkPickerTitle"),
          onKeyDown: (event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
            }
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "skw-sheet-head", children: t("linkPickerTitle") }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "skw-sheet-body", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                "input",
                {
                  ref: searchRef,
                  className: "skw-input",
                  type: "search",
                  value: query,
                  placeholder: t("linkPickerSearch"),
                  "aria-label": t("linkPickerSearch"),
                  onChange: (event) => setQuery(event.target.value),
                  onKeyDown: (event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      pickFirst();
                    }
                  }
                }
              ),
              visible.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "skw-picker-empty", children: t("linkPickerEmpty") }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "skw-picker-list", "aria-label": t("linkPickerHint"), children: visible.map((note) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
                "button",
                {
                  className: "skw-picker-item",
                  type: "button",
                  "data-color": note.color,
                  onClick: () => onPick(note),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "skw-picker-dot", style: { background: colorOf(note) }, "aria-hidden": "true" }),
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "skw-picker-copy", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "skw-picker-title", children: note.title || plainTextSummary(note.body, 70) }),
                      note.tags.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "skw-picker-tags", children: note.tags.map((tag) => `#${tag}`).join(" ") })
                    ] })
                  ]
                },
                note.id
              )) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "skw-sheet-foot", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "skw-hint", children: source.title || plainTextSummary(source.body, 40) }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "skw-spacer" }),
              /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { className: "skw-btn", type: "button", onClick: onClose, children: t("cancel") })
            ] })
          ]
        }
      )
    }
  );
}

// src/client/editor.tsx
var import_react3 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");
var INDENT_WIDTH2 = 2;
var INDENT = " ".repeat(INDENT_WIDTH2);
var MIN_HEIGHT_PX = 88;
var VIEWPORT_SHARE = 0.6;
function clampRange(value, start, end) {
  const length = value.length;
  const from = Math.min(Math.max(0, start), length);
  const to = Math.min(Math.max(from, end), length);
  return { start: from, end: to };
}
function lineBounds(value, position) {
  const at = Math.min(Math.max(0, position), value.length);
  const from = value.lastIndexOf("\n", at - 1) + 1;
  const next = value.indexOf("\n", at);
  return { from, to: next === -1 ? value.length : next };
}
function touchedLines(value, start, end) {
  const first = lineBounds(value, start);
  const tail = end > start && value[end - 1] === "\n" ? end - 1 : end;
  const last = lineBounds(value, tail);
  return { from: first.from, to: last.to };
}
function rewriteRange(value, start, end, range, rewrite) {
  const lines = value.slice(range.from, range.to).split("\n");
  const spans = [];
  const out = [];
  let consumed = 0;
  const firstIndex = lineIndexOf(value, range.from);
  lines.forEach((line, offset) => {
    const next = rewrite(line, firstIndex + offset);
    const from = range.from + consumed;
    spans.push({ from, to: from + line.length, delta: next.length - line.length });
    consumed += line.length + 1;
    out.push(next);
  });
  const collapsed = start === end;
  const mapPosition = (position) => {
    let shift = 0;
    for (const span of spans) {
      if (position > span.to) {
        shift += span.delta;
        continue;
      }
      if (position >= span.from) {
        shift += position === span.from ? collapsed ? Math.max(span.delta, 0) : 0 : span.delta;
      }
      break;
    }
    return position + shift;
  };
  const nextValue = value.slice(0, range.from) + out.join("\n") + value.slice(range.to);
  const caret = clampRange(nextValue, mapPosition(start), mapPosition(end));
  return { value: nextValue, start: caret.start, end: caret.end };
}
function rewriteLines(value, start, end, rewrite) {
  return rewriteRange(value, start, end, touchedLines(value, start, end), rewrite);
}
function leadingSpace(line) {
  return /^[ \t]*/.exec(line)?.[0] ?? "";
}
var HEADING_MARKER = /^([ \t]*)(#{1,6})[ \t]+/;
var TODO_MARKER = /^([ \t]*)([-*+])[ \t]+\[[ xX]\][ \t]+/;
var ORDERED_MARKER = /^([ \t]*)(\d{1,9})([.)])[ \t]+/;
var BULLET_MARKER = /^([ \t]*)([-*+])[ \t]+/;
var QUOTE_MARKER = /^([ \t]*)>[ \t]?/;
var RULE_MARKER = /^([ \t]*)(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
function stripBlockMarker(line) {
  for (const marker of [HEADING_MARKER, TODO_MARKER, ORDERED_MARKER, BULLET_MARKER, QUOTE_MARKER]) {
    const match = marker.exec(line);
    if (match !== null) return line.slice(match[0].length);
  }
  const rule = RULE_MARKER.exec(line);
  if (rule !== null) return "";
  return line.slice(leadingSpace(line).length);
}
function wrapSelection(ctx, open, close) {
  const selected = ctx.value.slice(ctx.start, ctx.end);
  const inner = ctx.start + open.length;
  return {
    value: `${ctx.value.slice(0, ctx.start)}${open}${selected}${close}${ctx.value.slice(ctx.end)}`,
    // An empty selection leaves the caret BETWEEN the markers, which is where
    // the user is about to type; a selection stays selected so it can be
    // wrapped again or typed over.
    start: inner,
    end: inner + selected.length
  };
}
function applyHeading(level) {
  return (ctx) => rewriteLines(ctx.value, ctx.start, ctx.end, (line) => {
    const indent = leadingSpace(line);
    return `${indent}${"#".repeat(level)} ${stripBlockMarker(line)}`;
  });
}
function applyList(kind) {
  return (ctx) => {
    let nextNumber = null;
    return rewriteLines(ctx.value, ctx.start, ctx.end, (line) => {
      const indent = leadingSpace(line);
      const body = stripBlockMarker(line);
      if (kind === "bullet") return `${indent}- ${body}`;
      if (kind === "todo") return `${indent}- [ ] ${body}`;
      if (nextNumber === null) {
        const existing = ORDERED_MARKER.exec(line);
        nextNumber = existing === null ? 1 : Number(existing[2]);
      }
      const number = nextNumber;
      nextNumber += 1;
      return `${indent}${number}. ${body}`;
    });
  };
}
function applyQuote(ctx) {
  const range = touchedLines(ctx.value, ctx.start, ctx.end);
  const lines = ctx.value.slice(range.from, range.to).split("\n");
  const quoted = lines.every((line) => line.trim() === "" || QUOTE_MARKER.test(line));
  return rewriteLines(ctx.value, ctx.start, ctx.end, (line) => {
    if (line.trim() === "") return line;
    if (!quoted) return QUOTE_MARKER.test(line) ? line : `> ${line}`;
    const match = QUOTE_MARKER.exec(line);
    return match === null ? line : `${match[1] ?? ""}${line.slice(match[0].length)}`;
  });
}
function insertBlock(ctx, block, caretInBlock) {
  const before = ctx.value.slice(0, ctx.start);
  const after = ctx.value.slice(ctx.end);
  const lead = before === "" || before.endsWith("\n") ? "" : "\n";
  const trail = after.startsWith("\n") ? "" : "\n";
  const position = before.length + lead.length;
  return {
    value: `${before}${lead}${block}${trail}${after}`,
    start: position + caretInBlock,
    end: position + caretInBlock
  };
}
function tableSkeleton(locale) {
  const cell = (index) => locale === "zh" ? `\u5217 ${index}` : `Column ${index}`;
  const header = `| ${cell(1)} | ${cell(2)} | ${cell(3)} |`;
  const divider = "| --- | --- | --- |";
  const empty = "|   |   |   |";
  const rows = [header, divider, empty, empty];
  return {
    block: rows.join("\n"),
    // Park the caret in the first empty body cell: the header labels are
    // placeholders to overwrite, the body is what the user came to fill in.
    caretInBlock: header.length + 1 + divider.length + 1 + 2
  };
}
function pad2(value) {
  return String(value).padStart(2, "0");
}
function stamp(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}
function insertStamp(ctx) {
  const text = stamp(/* @__PURE__ */ new Date());
  const position = ctx.start + text.length;
  return {
    value: `${ctx.value.slice(0, ctx.start)}${text}${ctx.value.slice(ctx.end)}`,
    start: position,
    end: position
  };
}
function insertCodeBlock(ctx) {
  const body = ctx.value.slice(ctx.start, ctx.end);
  const block = `\`\`\`
${body}
\`\`\``;
  return insertBlock(ctx, block, 4 + body.length);
}
var TOOLBAR_LABEL = {
  key: "toolbarLabel",
  zh: "\u7F16\u8F91\u5DE5\u5177\u680F",
  en: "Formatting toolbar"
};
var TOOLBAR = [
  {
    id: "structure",
    key: "toolbarStructure",
    zh: "\u7ED3\u6784",
    en: "Structure",
    actions: [
      { id: "h1", key: "mdH1", zh: "\u4E00\u7EA7\u6807\u9898", en: "Heading 1", glyph: "H1", run: applyHeading(1) },
      { id: "h2", key: "mdH2", zh: "\u4E8C\u7EA7\u6807\u9898", en: "Heading 2", glyph: "H2", run: applyHeading(2) },
      { id: "h3", key: "mdH3", zh: "\u4E09\u7EA7\u6807\u9898", en: "Heading 3", glyph: "H3", run: applyHeading(3) },
      { id: "quote", key: "mdQuote", zh: "\u5F15\u7528", en: "Blockquote", glyph: "\u275D", run: applyQuote },
      { id: "rule", key: "mdHr", zh: "\u5206\u5272\u7EBF", en: "Divider", glyph: "\u2014", run: (ctx) => insertBlock(ctx, "---", 4) },
      { id: "code-block", key: "mdCodeBlock", zh: "\u4EE3\u7801\u5757", en: "Code block", glyph: "{ }", run: insertCodeBlock }
    ]
  },
  {
    id: "lists",
    key: "toolbarList",
    zh: "\u5217\u8868",
    en: "Lists",
    actions: [
      { id: "bullet", key: "mdBullet", zh: "\u65E0\u5E8F\u5217\u8868", en: "Bullet list", glyph: "\u2022", run: applyList("bullet") },
      { id: "ordered", key: "mdOrdered", zh: "\u6709\u5E8F\u5217\u8868", en: "Numbered list", glyph: "1.", run: applyList("ordered") },
      { id: "todo", key: "mdTodo", zh: "\u5F85\u529E", en: "Todo", glyph: "\u2611", run: applyList("todo") }
    ]
  },
  {
    id: "table",
    key: "toolbarTable",
    zh: "\u8868\u683C",
    en: "Table",
    actions: [
      {
        id: "table",
        key: "mdTable",
        zh: "\u63D2\u5165\u8868\u683C",
        en: "Insert table",
        glyph: "\u25A6",
        run: (ctx) => {
          const { block, caretInBlock } = tableSkeleton(ctx.locale);
          return insertBlock(ctx, block, caretInBlock);
        }
      }
    ]
  },
  {
    id: "inline",
    key: "toolbarInline",
    zh: "\u884C\u5185",
    en: "Inline",
    actions: [
      { id: "bold", key: "mdBold", zh: "\u7C97\u4F53", en: "Bold", glyph: "B", style: "bold", run: (ctx) => wrapSelection(ctx, "**", "**") },
      // `*` rather than `_`: the parser refuses an underscore pair that touches a
      // word character (`snake_case_name` is an identifier), so italicising a
      // word inside a sentence produced `ab_cd_` — literal text, no <em>. An
      // empty selection produced `__`, which is a STRONG run and rendered bold.
      // The asterisk has no such word-boundary rule, so it always works.
      { id: "italic", key: "mdItalic", zh: "\u659C\u4F53", en: "Italic", glyph: "I", style: "italic", run: (ctx) => wrapSelection(ctx, "*", "*") },
      { id: "strike", key: "mdStrike", zh: "\u5220\u9664\u7EBF", en: "Strikethrough", glyph: "S", style: "strike", run: (ctx) => wrapSelection(ctx, "~~", "~~") },
      { id: "code", key: "mdCode", zh: "\u884C\u5185\u4EE3\u7801", en: "Inline code", glyph: "<>", run: (ctx) => wrapSelection(ctx, "`", "`") },
      { id: "link", key: "mdLink", zh: "\u94FE\u63A5", en: "Link", glyph: "\u26D3", run: (ctx) => wrapSelection(ctx, "[", "](https://)") }
    ]
  },
  {
    id: "other",
    key: "toolbarOther",
    zh: "\u5176\u4ED6",
    en: "Other",
    actions: [{ id: "timestamp", key: "mdTimestamp", zh: "\u65E5\u671F\u65F6\u95F4", en: "Date and time", glyph: "\u231A", run: insertStamp }]
  }
];
var TOOLBAR_KEYS = [
  TOOLBAR_LABEL.key,
  ...TOOLBAR.flatMap((group) => [group.key, ...group.actions.map((action) => action.key)])
];
function columnsOf(prefix) {
  let width = 0;
  for (const char of prefix) {
    width += char === "	" ? INDENT_WIDTH2 - width % INDENT_WIDTH2 : 1;
  }
  return width;
}
var INDENT_STEP = INDENT_WIDTH2;
function indentSelection(value, start, end, direction) {
  const range = touchedLines(value, start, end);
  const before = value.split("\n");
  const edit = rewriteRange(value, start, end, range, (line) => {
    if (line.trim() === "") return line;
    const prefix = leadingSpace(line);
    const body = line.slice(prefix.length);
    const columns2 = columnsOf(prefix);
    const atLevel = (level2) => prefix.includes("	") ? "	".repeat(level2) : " ".repeat(level2 * INDENT_STEP);
    if (direction === 1) {
      const level2 = Math.floor(columns2 / INDENT_STEP);
      return `${atLevel(level2 + 1)}${body}`;
    }
    const level = Math.ceil(columns2 / INDENT_STEP);
    return `${atLevel(Math.max(0, level - 1))}${body}`;
  });
  if (edit.value === value) return edit;
  return renumberAfterIndent(before, edit, lineIndexOf(value, range.from), lineIndexOf(value, range.to));
}
function fenceSpans(lines) {
  const spanOf = lines.map(() => null);
  let open = null;
  lines.forEach((line, index) => {
    const marker = FENCE_OPEN.exec(line.trimStart())?.[1] ?? "";
    if (open === null) {
      if (marker !== "") {
        const span = { start: index, end: index, indent: columnsOf(leadingSpace(line)) };
        open = { span, char: marker.charAt(0), length: marker.length };
        spanOf[index] = span;
      }
      return;
    }
    spanOf[index] = open.span;
    open.span.end = index;
    if (marker !== "" && marker.charAt(0) === open.char && marker.length >= open.length) open = null;
  });
  return spanOf;
}
var FENCE_OPEN = /^(`{3,}|~{3,})/;
function lineIndexOf(value, position) {
  const at = Math.min(Math.max(0, position), value.length);
  let index = 0;
  for (let cursor = 0; cursor < at; cursor += 1) {
    if (value.charCodeAt(cursor) === 10) index += 1;
  }
  return index;
}
function lineOffsets(value) {
  const offsets = [0];
  for (let cursor = 0; cursor < value.length; cursor += 1) {
    if (value.charCodeAt(cursor) === 10) offsets.push(cursor + 1);
  }
  return offsets;
}
function orderedItemAt(lines, index) {
  const line = lines[index];
  if (line === void 0) return null;
  const match = ORDERED_MARKER.exec(line);
  if (match === null) return null;
  return { index, number: Number(match[2] ?? "0"), delimiter: match[3] ?? "." };
}
function orderedRunAt(lines, index, fences) {
  if (fences?.[index] != null) return null;
  const seed = orderedItemAt(lines, index);
  if (seed === null) return null;
  const base = columnsOf(leadingSpace(lines[index] ?? ""));
  let first = index;
  let cursor = index - 1;
  while (cursor >= 0) {
    const span = fences?.[cursor] ?? null;
    if (span !== null) {
      if (span.indent >= base + INDENT_WIDTH2) {
        cursor = span.start - 1;
        continue;
      }
      break;
    }
    const text = lines[cursor] ?? "";
    if (text.trim() === "") {
      cursor -= 1;
      continue;
    }
    const indent = columnsOf(leadingSpace(text));
    if (indent === base) {
      if (orderedItemAt(lines, cursor) === null) break;
      first = cursor;
      cursor -= 1;
      continue;
    }
    if (indent > base) {
      cursor -= 1;
      continue;
    }
    break;
  }
  const items = [];
  cursor = first;
  while (cursor < lines.length) {
    const span = fences?.[cursor] ?? null;
    if (span !== null) {
      if (span.indent >= base + INDENT_WIDTH2) {
        cursor = span.end + 1;
        continue;
      }
      break;
    }
    const text = lines[cursor] ?? "";
    if (text.trim() === "") {
      cursor += 1;
      continue;
    }
    const indent = columnsOf(leadingSpace(text));
    if (indent === base) {
      const item = orderedItemAt(lines, cursor);
      if (item === null) break;
      items.push(item);
      cursor += 1;
      continue;
    }
    if (indent > base) {
      cursor += 1;
      continue;
    }
    break;
  }
  return items.length === 0 ? null : { indent: base, items };
}
function withOrderedNumber(line, number) {
  const match = ORDERED_MARKER.exec(line);
  if (match === null) return line;
  const indent = match[1] ?? "";
  const digits = match[2] ?? "";
  const delimiter = match[3] ?? ".";
  const gap = match[0].slice(indent.length + digits.length + delimiter.length);
  return `${indent}${number}${delimiter}${gap}${line.slice(match[0].length)}`;
}
function renumberLines(value, start, end, numbers) {
  if (numbers.size === 0) return { value, start, end };
  const lines = value.split("\n");
  const offsets = lineOffsets(value);
  let first = Number.POSITIVE_INFINITY;
  let last = -1;
  for (const index of numbers.keys()) {
    if (index < first) first = index;
    if (index > last) last = index;
  }
  if (last < 0 || first >= lines.length) return { value, start, end };
  const from = offsets[first] ?? 0;
  const range = { from, to: (offsets[last] ?? from) + (lines[last] ?? "").length };
  return rewriteRange(value, start, end, range, (line, absolute) => {
    const number = numbers.get(absolute);
    return number === void 0 ? line : withOrderedNumber(line, number);
  });
}
function renumberTail(value, caret) {
  const lines = value.split("\n");
  const index = lineIndexOf(value, caret);
  const run = orderedRunAt(lines, index, fenceSpans(lines));
  if (run === null) return { value, start: caret, end: caret };
  const position = run.items.findIndex((item) => item.index === index);
  const anchor = run.items[position];
  if (anchor === void 0) return { value, start: caret, end: caret };
  const numbers = /* @__PURE__ */ new Map();
  for (let next = position + 1; next < run.items.length; next += 1) {
    const item = run.items[next];
    if (item !== void 0) numbers.set(item.index, anchor.number + (next - position));
  }
  return renumberLines(value, caret, caret, numbers);
}
function renumberAfterDrop(edit, run, dropped) {
  if (run === null) return edit;
  const head = run.items[0];
  if (head === void 0) return edit;
  const survivors = run.items.filter((item) => item.index !== dropped);
  if (survivors.length === 0) return edit;
  const start = head.index === dropped ? 1 : head.number;
  const numbers = /* @__PURE__ */ new Map();
  survivors.forEach((item, position) => {
    numbers.set(item.index > dropped ? item.index - 1 : item.index, start + position);
  });
  return renumberLines(edit.value, edit.start, edit.end, numbers);
}
function renumberAfterIndent(before, result, from, to) {
  const after = result.value.split("\n");
  if (before.length !== after.length) return result;
  const moved = /* @__PURE__ */ new Set();
  for (let index = from; index <= to; index += 1) {
    if (columnsOf(leadingSpace(before[index] ?? "")) !== columnsOf(leadingSpace(after[index] ?? ""))) {
      moved.add(index);
    }
  }
  if (moved.size === 0) return result;
  const fencesBefore = fenceSpans(before);
  const fencesAfter = fenceSpans(after);
  const numbers = /* @__PURE__ */ new Map();
  const sources = /* @__PURE__ */ new Map();
  for (const index of moved) {
    const run = orderedRunAt(before, index, fencesBefore);
    if (run === null) continue;
    sources.set(run.items[0]?.index ?? index, run);
  }
  for (const run of sources.values()) {
    const head = run.items[0];
    if (head === void 0) continue;
    const survivors = run.items.filter((item) => !moved.has(item.index));
    if (survivors.length === 0) continue;
    const start = moved.has(head.index) ? 1 : head.number;
    survivors.forEach((item, position) => numbers.set(item.index, start + position));
  }
  const destinations = /* @__PURE__ */ new Map();
  for (const index of moved) {
    const run = orderedRunAt(after, index, fencesAfter);
    if (run === null) continue;
    destinations.set(run.items[0]?.index ?? index, run);
  }
  for (const run of destinations.values()) {
    const head = run.items[0];
    if (head === void 0) continue;
    const start = moved.has(head.index) ? 1 : numbers.get(head.index) ?? head.number;
    run.items.forEach((item, position) => numbers.set(item.index, start + position));
  }
  return renumberLines(result.value, result.start, result.end, numbers);
}
var TABLE_DIVIDER2 = /^\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/;
function splitTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  if (trimmed.trim() === "") return [];
  return trimmed.split("|");
}
function tableInsertion(lines, index) {
  const isRow = (at) => (lines[at] ?? "").trimStart().includes("|");
  const isDivider = (at) => TABLE_DIVIDER2.test((lines[at] ?? "").trimStart());
  let first = index;
  while (first > 0 && isRow(first - 1)) first -= 1;
  if (!isDivider(first + 1)) return null;
  const cells = splitTableRow(lines[index] ?? "");
  if (cells.length === 0) return null;
  let last = index;
  if (index === first) {
    last = first + 1;
    while (isRow(last + 1) && !isDivider(last + 1)) last += 1;
  } else {
    while (isRow(last + 1)) last += 1;
  }
  return { at: last, columns: cells.length };
}
var QUOTE_PREFIX = /^(?:>[ \t]?)+/;
var CONTINUE_TODO = /^([ \t]*)([-*+])[ \t]+\[[ xX]\][ \t]+/;
var CONTINUE_BULLET = /^([ \t]*)([-*+])[ \t]+/;
var CONTINUE_ORDERED = /^([ \t]*)(\d{1,9})([.)])[ \t]+/;
function plainNewline(value, start, end) {
  const caret = start + 1;
  return { value: `${value.slice(0, start)}
${value.slice(end)}`, start: caret, end: caret };
}
function dropMarkerLine(value, from, to) {
  const end = to < value.length ? to + 1 : to;
  return { value: value.slice(0, from) + value.slice(end), start: from, end: from };
}
function continueLine(value, start, end) {
  const line = lineBounds(value, start);
  const text = value.slice(line.from, line.to);
  const lines = value.split("\n");
  const fences = fenceSpans(lines);
  const index = value.slice(0, line.from).split("\n").length - 1;
  if (fences[index] !== null) return plainNewline(value, start, end);
  const body = text.slice(leadingSpace(text).length);
  const quote = QUOTE_PREFIX.exec(body);
  if (quote !== null) {
    const prefix2 = leadingSpace(text);
    if (start - line.from < prefix2.length + quote[0].length) return null;
    if (body.slice(quote[0].length).trim() === "") return dropMarkerLine(value, line.from, line.to);
    const marker2 = quote[0].endsWith(" ") || quote[0].endsWith("	") ? quote[0] : `${quote[0]} `;
    const insert = `
${prefix2}${marker2}`;
    const caret = start + insert.length;
    return { value: value.slice(0, start) + insert + value.slice(end), start: caret, end: caret };
  }
  const todo = CONTINUE_TODO.exec(text);
  const bullet = todo === null ? CONTINUE_BULLET.exec(text) : null;
  const ordered = todo === null && bullet === null ? CONTINUE_ORDERED.exec(text) : null;
  const marker = (todo ?? bullet ?? ordered)?.[0];
  if (marker !== void 0) {
    if (start - line.from >= marker.length) {
      const itemBody = text.slice(marker.length);
      if (itemBody.trim() === "") {
        const dropped = dropMarkerLine(value, line.from, line.to);
        if (ordered === null) return dropped;
        return renumberAfterDrop(dropped, orderedRunAt(lines, index, fences), index);
      }
      const indent = leadingSpace(text);
      const nextMarker = todo !== null ? `${indent}${todo[2] ?? "-"} [ ] ` : bullet !== null ? `${indent}${bullet[2] ?? "-"} ` : `${indent}${Number(ordered?.[2] ?? "1") + 1}${ordered?.[3] ?? "."} `;
      const insert = `
${nextMarker}`;
      const caret = start + insert.length;
      const next = { value: value.slice(0, start) + insert + value.slice(end), start: caret, end: caret };
      return ordered === null ? next : renumberTail(next.value, next.start);
    }
  }
  const table = tableInsertion(lines, index);
  if (table !== null) {
    if (start !== line.to) return null;
    const row = `|${"   |".repeat(table.columns)}`;
    const at = lines.slice(0, table.at + 1).reduce((sum, entry) => sum + entry.length + 1, 0) - 1;
    const insert = `
${row}`;
    const caret = at + 3;
    return {
      value: `${value.slice(0, at)}${insert}${value.slice(at)}`,
      start: caret,
      end: caret
    };
  }
  const prefix = leadingSpace(text);
  if (prefix !== "" && text.trim() !== "" && start - line.from >= prefix.length) {
    const insert = `
${prefix}`;
    const caret = start + insert.length;
    return { value: value.slice(0, start) + insert + value.slice(end), start: caret, end: caret };
  }
  return null;
}
function MarkdownEditor(props) {
  const {
    value,
    onChange,
    onSave,
    onEscape,
    maxLength,
    placeholder,
    label,
    toolbar = true,
    autoFocus = true,
    fill = false,
    disabled = false,
    locale = "zh",
    t,
    hidden = false
  } = props;
  const labelOf = (0, import_react3.useCallback)(
    (pair) => {
      if (t === void 0) return pair[locale];
      const translated = t(pair.key);
      return translated === pair.key ? pair[locale] : translated;
    },
    [locale, t]
  );
  const areaRef = (0, import_react3.useRef)(null);
  const composing = (0, import_react3.useRef)(false);
  const justEnded = (0, import_react3.useRef)(false);
  const tabEscape = (0, import_react3.useRef)(false);
  const pending = (0, import_react3.useRef)(null);
  const guarded = (0, import_react3.useCallback)((event) => {
    const native = event.nativeEvent;
    if (composing.current || native.isComposing || native.keyCode === 229) return true;
    if (justEnded.current) {
      justEnded.current = false;
      return true;
    }
    return false;
  }, []);
  (0, import_react3.useEffect)(() => {
    const node = areaRef.current;
    if (node === null) return;
    let expiry = null;
    const clearExpiry = () => {
      if (expiry !== null) {
        clearTimeout(expiry);
        expiry = null;
      }
    };
    const open = () => {
      composing.current = true;
      justEnded.current = false;
      clearExpiry();
    };
    const close = () => {
      composing.current = false;
      justEnded.current = true;
      tabEscape.current = false;
      clearExpiry();
      expiry = setTimeout(() => {
        justEnded.current = false;
        expiry = null;
      }, 0);
    };
    const settle = () => {
      justEnded.current = false;
      clearExpiry();
    };
    const reset = () => {
      composing.current = false;
      justEnded.current = false;
      tabEscape.current = false;
      clearExpiry();
    };
    node.addEventListener("compositionstart", open);
    node.addEventListener("compositionend", close);
    node.addEventListener("keyup", settle);
    window.addEventListener("blur", reset);
    return () => {
      clearExpiry();
      node.removeEventListener("compositionstart", open);
      node.removeEventListener("compositionend", close);
      node.removeEventListener("keyup", settle);
      window.removeEventListener("blur", reset);
    };
  }, []);
  const applyPending = (0, import_react3.useCallback)(() => {
    const node = areaRef.current;
    const slot = pending.current;
    if (node === null || slot === null) return;
    if (node.value !== slot.expected) {
      pending.current = null;
      return;
    }
    pending.current = null;
    if (composing.current) return;
    if (slot.focus && node.ownerDocument.activeElement !== node) node.focus();
    node.setSelectionRange(slot.start, slot.end);
  }, []);
  (0, import_react3.useLayoutEffect)(() => {
    applyPending();
  }, [applyPending, value]);
  const measure = (0, import_react3.useCallback)(() => {
    const node = areaRef.current;
    if (node === null) return;
    if (fill) {
      node.style.height = "";
      node.style.overflowY = "";
      return;
    }
    const view = node.ownerDocument.defaultView;
    const cap = Math.max(MIN_HEIGHT_PX, Math.round((view === null ? 0 : view.innerHeight) * VIEWPORT_SHARE));
    node.style.height = "auto";
    const border = Math.max(0, node.offsetHeight - node.clientHeight);
    const wanted = node.scrollHeight + border;
    node.style.height = `${Math.min(Math.max(wanted, MIN_HEIGHT_PX), cap)}px`;
    node.style.overflowY = wanted > cap ? "auto" : "hidden";
  }, [fill]);
  (0, import_react3.useLayoutEffect)(() => {
    measure();
  }, [measure, value, disabled]);
  (0, import_react3.useEffect)(() => {
    const node = areaRef.current;
    if (node === null || fill) return;
    let lastWidth = 0;
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0);
      if (width === lastWidth) return;
      lastWidth = width;
      measure();
    });
    observer?.observe(node.parentElement ?? node);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [fill, measure]);
  (0, import_react3.useLayoutEffect)(() => {
    if (!autoFocus) return;
    const node = areaRef.current;
    if (node === null) return;
    node.focus();
    const end = node.value.length;
    if (!composing.current) node.setSelectionRange(end, end);
  }, [autoFocus]);
  const wasHidden = (0, import_react3.useRef)(hidden);
  (0, import_react3.useLayoutEffect)(() => {
    if (wasHidden.current && !hidden) {
      const node = areaRef.current;
      if (node !== null && !composing.current) node.focus();
    }
    wasHidden.current = hidden;
  }, [hidden]);
  const commit = (0, import_react3.useCallback)(
    (edit) => {
      if (edit === null) return;
      const node = areaRef.current;
      if (node === null) return;
      if (maxLength !== void 0 && edit.value.length > maxLength) return;
      if (edit.value === value) {
        if (!composing.current) node.setSelectionRange(edit.start, edit.end);
        return;
      }
      pending.current = {
        expected: edit.value,
        start: edit.start,
        end: edit.end,
        focus: node.ownerDocument.activeElement === node
      };
      onChange(edit.value);
    },
    [maxLength, onChange, value]
  );
  function saveOnce(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) onSave?.();
  }
  function onKeyDown(event) {
    if (guarded(event)) return;
    const node = event.currentTarget;
    const modifier = event.metaKey || event.ctrlKey;
    if (event.key !== "Tab" && event.key !== "Escape") tabEscape.current = false;
    if (modifier && (event.key === "s" || event.key === "S")) {
      saveOnce(event);
      return;
    }
    if (modifier && event.key === "Enter") {
      saveOnce(event);
      return;
    }
    if (event.key === "Escape") {
      tabEscape.current = true;
      onEscape?.();
      return;
    }
    if (event.key === "Tab") {
      if (tabEscape.current) {
        tabEscape.current = false;
        return;
      }
      event.preventDefault();
      commit(indentSelection(value, node.selectionStart, node.selectionEnd, event.shiftKey ? -1 : 1));
      return;
    }
    if (event.key === "Enter" && !modifier && !event.shiftKey && !event.altKey) {
      const continuation = continueLine(value, node.selectionStart, node.selectionEnd);
      if (continuation === null) return;
      event.preventDefault();
      commit(continuation);
    }
  }
  function onToolbarMouseDown(event) {
    event.preventDefault();
  }
  function runAction(action) {
    const node = areaRef.current;
    if (node === null) return;
    commit(action.run({ value, start: node.selectionStart, end: node.selectionEnd, locale }));
  }
  const rootStyle = hidden ? { display: "none" } : void 0;
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "div",
    {
      className: "skw-ed-root",
      style: rootStyle,
      "data-hidden": hidden ? "true" : void 0,
      "data-disabled": disabled ? "true" : void 0,
      "data-fill": fill ? "true" : void 0,
      "aria-hidden": hidden ? "true" : void 0,
      children: [
        toolbar && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "div",
          {
            className: "skw-ed-toolbar",
            role: "toolbar",
            "aria-label": labelOf(TOOLBAR_LABEL),
            onMouseDown: onToolbarMouseDown,
            children: TOOLBAR.map((group) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "skw-ed-group", role: "group", "aria-label": labelOf(group), children: group.actions.map((action) => /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              "button",
              {
                type: "button",
                className: "skw-ed-btn",
                "data-action": action.id,
                "data-style": action.style,
                "aria-label": labelOf(action),
                title: labelOf(action),
                disabled,
                onClick: () => {
                  runAction(action);
                },
                children: action.glyph
              },
              action.id
            )) }, group.id))
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "textarea",
          {
            ref: areaRef,
            className: "skw-ed-input",
            value,
            onChange: (event) => {
              onChange(event.target.value);
            },
            onKeyDown,
            placeholder,
            maxLength,
            disabled,
            "aria-label": label,
            autoComplete: "off",
            spellCheck: true
          }
        )
      ]
    }
  );
}
var EDITOR_CSS = `
.skw-ed-root { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.skw-ed-root *, .skw-ed-root *::before, .skw-ed-root *::after { box-sizing: border-box; }
.skw-ed-root[data-disabled="true"] { opacity: .7; }
/* Hidden by the composer's preview toggle. The inline style is what actually
   hides it (an author display rule beats the UA sheet's [hidden] rule, so the
   attribute alone leaves the editor laid out); this rule is the belt to that
   braces for a caller that sets the data attribute without the style. */
.skw-ed-root[data-hidden="true"] { display: none !important; }
/* Fill mode: the sheet gives the editor a box and the editor fills it, so a
   taller sheet means more visible text instead of more empty sheet. */
.skw-ed-root[data-fill="true"] { flex: 1 1 auto; min-height: 0; }
.skw-ed-root[data-fill="true"] .skw-ed-input { flex: 1 1 auto; min-height: 96px; }
.skw-ed-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 1px; padding: 2px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.skw-ed-group { display: inline-flex; align-items: center; gap: 1px; padding: 0 2px; }
.skw-ed-group + .skw-ed-group { border-left: 1px solid var(--dsw-alias-border-l1); }
.skw-ed-btn { min-width: 24px; height: 24px; padding: 0 5px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.skw-ed-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.skw-ed-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.skw-ed-btn[data-style="bold"] { font-weight: 650; }
.skw-ed-btn[data-style="italic"] { font-style: italic; }
.skw-ed-btn[data-style="strike"] { text-decoration: line-through; }
.skw-ed-btn[disabled] { opacity: .45; cursor: default; }
.skw-ed-input { width: 100%; min-height: ${MIN_HEIGHT_PX}px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; resize: none; overflow-y: auto; overflow-x: hidden; tab-size: ${INDENT_WIDTH2}; }
.skw-ed-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.skw-ed-input:focus-visible { outline: none; border-color: var(--dsw-alias-brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.skw-ed-input:disabled { opacity: .7; }
`;

// src/client/use-sheet-size.ts
var import_react4 = require("react");

// src/client/sheet-size.ts
var SHEET_DEFAULT = { width: 880, height: 680 };
var SHEET_MIN = { width: 460, height: 380 };
var SHEET_MARGIN = 24;
var SHEET_STORAGE_KEY = "skillre-sticky-wall.sheet-size";
var SHEET_KEY_STEP = 16;
var SHEET_KEY_STEP_LARGE = 64;
function clampAxis(value, min, max) {
  const hi = Number.isFinite(max) ? Math.max(1, Math.round(max)) : Math.max(1, Math.round(min));
  const lo = Math.min(Math.round(min), hi);
  if (Number.isNaN(value)) return lo;
  if (value === Number.POSITIVE_INFINITY) return hi;
  if (value === Number.NEGATIVE_INFINITY) return lo;
  return Math.min(hi, Math.max(lo, Math.round(value)));
}
function clampSheetSize(size, viewport) {
  return {
    width: clampAxis(size.width, SHEET_MIN.width, viewport.width - SHEET_MARGIN * 2),
    height: clampAxis(size.height, SHEET_MIN.height, viewport.height - SHEET_MARGIN * 2)
  };
}
function resizeSheet(start, delta, viewport) {
  return clampSheetSize({ width: start.width + delta.dx, height: start.height + delta.dy }, viewport);
}
function mergePreference(previous, applied, next) {
  return {
    width: next.width === applied.width ? previous.width : next.width,
    height: next.height === applied.height ? previous.height : next.height
  };
}
function arrowDelta(key, large) {
  const step = large ? SHEET_KEY_STEP_LARGE : SHEET_KEY_STEP;
  switch (key) {
    case "ArrowLeft":
      return { dx: -step, dy: 0 };
    case "ArrowRight":
      return { dx: step, dy: 0 };
    case "ArrowUp":
      return { dx: 0, dy: -step };
    case "ArrowDown":
      return { dx: 0, dy: step };
    default:
      return null;
  }
}
function parseSheetSize(raw) {
  if (raw === null) return null;
  const text = raw.trim();
  if (text === "") return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const record = parsed;
  const width = record.width;
  const height = record.height;
  if (typeof width !== "number" || typeof height !== "number") return null;
  if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
  if (width <= 0 || height <= 0) return null;
  return { width: Math.round(width), height: Math.round(height) };
}
function serializeSheetSize(size) {
  return JSON.stringify({ width: Math.round(size.width), height: Math.round(size.height) });
}
function readSheetSize(storage) {
  if (storage === null || storage === void 0) return null;
  try {
    return parseSheetSize(storage.getItem(SHEET_STORAGE_KEY));
  } catch {
    return null;
  }
}
function writeSheetSize(storage, size) {
  if (storage === null || storage === void 0) return;
  try {
    storage.setItem(SHEET_STORAGE_KEY, serializeSheetSize(size));
  } catch {
  }
}

// src/client/use-sheet-size.ts
function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
function viewportNow() {
  const width = typeof globalThis.innerWidth === "number" ? globalThis.innerWidth : 0;
  const height = typeof globalThis.innerHeight === "number" ? globalThis.innerHeight : 0;
  return { width: Math.max(1, width), height: Math.max(1, height) };
}
function useSheetSize() {
  const [preferred, setPreferred] = (0, import_react4.useState)(() => readSheetSize(browserStorage()) ?? { ...SHEET_DEFAULT });
  const [viewport, setViewport] = (0, import_react4.useState)(viewportNow);
  const latest = (0, import_react4.useRef)({ preferred, viewport });
  latest.current = { preferred, viewport };
  const storage = (0, import_react4.useRef)(null);
  storage.current ??= browserStorage();
  const persist = (0, import_react4.useCallback)((size) => {
    writeSheetSize(storage.current, size);
  }, []);
  const commit = (0, import_react4.useCallback)(
    (size) => {
      latest.current = { ...latest.current, preferred: size };
      setPreferred(size);
      persist(size);
    },
    [persist]
  );
  const reset = (0, import_react4.useCallback)(() => {
    commit({ ...SHEET_DEFAULT });
  }, [commit]);
  (0, import_react4.useLayoutEffect)(() => {
    const sync = () => {
      const next = viewportNow();
      const current = latest.current.viewport;
      if (next.width === current.width && next.height === current.height) return;
      latest.current = { ...latest.current, viewport: next };
      setViewport(next);
    };
    globalThis.addEventListener?.("resize", sync);
    return () => {
      globalThis.removeEventListener?.("resize", sync);
    };
  }, []);
  const drag = (0, import_react4.useRef)(null);
  const onPointerDown = (0, import_react4.useCallback)((event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    try {
      event.currentTarget.focus();
    } catch {
    }
    drag.current = {
      pointerId: event.pointerId,
      start: clampSheetSize(latest.current.preferred, latest.current.viewport),
      startPreference: latest.current.preferred,
      x: event.clientX,
      y: event.clientY,
      moved: false
    };
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
    }
  }, []);
  const onPointerMove = (0, import_react4.useCallback)((event) => {
    const current = drag.current;
    if (current === null || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    if (dx === 0 && dy === 0) return;
    current.moved = true;
    const next = resizeSheet(current.start, { dx, dy }, latest.current.viewport);
    latest.current = { ...latest.current, preferred: next };
    setPreferred(next);
  }, []);
  const finish = (0, import_react4.useCallback)(
    (event) => {
      const current = drag.current;
      if (current === null || current.pointerId !== event.pointerId) return;
      drag.current = null;
      try {
        event.currentTarget.releasePointerCapture?.(current.pointerId);
      } catch {
      }
      if (!current.moved) return;
      const applied = clampSheetSize(current.startPreference, latest.current.viewport);
      commit(mergePreference(current.startPreference, applied, latest.current.preferred));
    },
    [commit]
  );
  const onKeyDown = (0, import_react4.useCallback)(
    (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.repeat) return;
      if (event.key === "0") {
        event.preventDefault();
        event.stopPropagation();
        reset();
        return;
      }
      const delta = arrowDelta(event.key, event.shiftKey);
      if (delta === null) return;
      event.preventDefault();
      event.stopPropagation();
      const applied = clampSheetSize(latest.current.preferred, latest.current.viewport);
      const next = resizeSheet(applied, delta, latest.current.viewport);
      commit(mergePreference(latest.current.preferred, applied, next));
    },
    [commit, reset]
  );
  return {
    size: clampSheetSize(preferred, viewport),
    bounds: {
      min: clampSheetSize({ width: 0, height: 0 }, viewport),
      max: clampSheetSize({ width: Number.POSITIVE_INFINITY, height: Number.POSITIVE_INFINITY }, viewport)
    },
    grip: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
      onKeyDown,
      onDoubleClick: reset
    }
  };
}

// src/client/view.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function isComposingEvent(event) {
  const native = "nativeEvent" in event ? event.nativeEvent : event;
  return native.isComposing === true || native.keyCode === 229;
}
var ZOOM_MIN = 0.35;
var ZOOM_MAX = 2;
var DRAG_THRESHOLD = 3;
var LINK_DRAG_THRESHOLD = 8;
var WIDTH_CYCLE = ["sm", "md", "lg"];
var DOT_PITCH = 22;
var WHEEL_PAN = 1;
var REVEAL_MS = 340;
var ARRIVAL_MS = 900;
var REFRESH_MS = 4e3;
function SidebarGlyph({ size = 18 }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { className: "skw-glyph", width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "4", y: "7.5", width: "11.5", height: "11.5", rx: "2", stroke: "currentColor", strokeWidth: "1.6" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M8.5 5.2h8.2a2.4 2.4 0 0 1 2.4 2.4v8.2", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M6.9 11h5.7M6.9 14.4h4", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", opacity: "0.75" })
  ] });
}
function formatTime(iso, locale) {
  const stamp2 = new Date(iso);
  if (Number.isNaN(stamp2.getTime())) return iso;
  const now = Date.now();
  const minutes = Math.round((now - stamp2.getTime()) / 6e4);
  const zh2 = locale.toLowerCase().startsWith("zh");
  if (minutes < 1) return zh2 ? "\u521A\u521A" : "just now";
  if (minutes < 60) return zh2 ? `${minutes} \u5206\u949F\u524D` : `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return zh2 ? `${hours} \u5C0F\u65F6\u524D` : `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return zh2 ? `${days} \u5929\u524D` : `${days}d ago`;
  return stamp2.toLocaleDateString(zh2 ? "zh-CN" : "en-US", { month: "short", day: "numeric" });
}
function parseTags(raw) {
  return raw.split(/[,，]/).map((tag) => tag.trim()).filter((tag) => tag !== "");
}
function formatTags(tags) {
  return tags.join(", ");
}
function clampZoom(value) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}
function sameNote(left, right) {
  if (left.title !== right.title || left.body !== right.body || left.color !== right.color || left.pinned !== right.pinned || left.archived !== right.archived || left.createdAt !== right.createdAt || left.updatedAt !== right.updatedAt || left.tags.length !== right.tags.length || left.tags.some((tag, index) => tag !== right.tags[index])) {
    return false;
  }
  if (left.layout === right.layout) return true;
  if (left.layout === null || right.layout === null) return false;
  return left.layout.x === right.layout.x && left.layout.y === right.layout.y && left.layout.rotate === right.layout.rotate && left.layout.width === right.layout.width;
}
function reconcileNotes(previous, next) {
  const byId = new Map(previous.map((note) => [note.id, note]));
  let changed = previous.length !== next.length;
  const merged = next.map((note) => {
    const old = byId.get(note.id);
    if (old !== void 0 && sameNote(old, note)) return old;
    changed = true;
    return note;
  });
  return changed ? merged : previous;
}
function Composer({
  draft,
  t,
  locale,
  busy,
  error,
  status,
  onChange,
  onSave,
  onCancel,
  related,
  onAddRelated,
  onRemoveRelated,
  onNavigateRelated
}) {
  const [preview, setPreview] = (0, import_react5.useState)(draft.id !== null);
  const [confirmDiscard, setConfirmDiscard] = (0, import_react5.useState)(false);
  const [pendingNavigate, setPendingNavigate] = (0, import_react5.useState)(null);
  const sheet = useSheetSize();
  const hintId = (0, import_react5.useId)();
  const initial = (0, import_react5.useRef)(JSON.stringify(draft));
  const dirty = JSON.stringify(draft) !== initial.current;
  const previousStatus = (0, import_react5.useRef)(status);
  (0, import_react5.useEffect)(() => {
    if (status === "saved" && previousStatus.current !== "saved") initial.current = JSON.stringify(draft);
    previousStatus.current = status;
  }, [status, draft]);
  const hiddenField = { display: "none" };
  const requestClose = () => {
    if (busy) return;
    if (dirty) {
      setPendingNavigate(null);
      setConfirmDiscard(true);
      return;
    }
    onCancel();
  };
  const navigateRelated = (note) => {
    if (busy) return;
    if (dirty) {
      setPendingNavigate(note);
      setConfirmDiscard(true);
      return;
    }
    onNavigateRelated(note);
  };
  const save = () => {
    if (busy) return;
    onSave();
  };
  const enterEditor = (event) => {
    if (!preview) return;
    if (event.target instanceof HTMLElement && event.target.closest("a") !== null) return;
    setPreview(false);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-scrim", role: "presentation", onMouseDown: (event) => {
    if (event.target === event.currentTarget) requestClose();
  }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
      "div",
      {
        className: "skw-sheet skw-sheet-composer",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": draft.id ? t("edit") : t("new"),
        style: { width: `${sheet.size.width}px`, height: `${sheet.size.height}px` },
        onKeyDown: (event) => {
          if (event.repeat) return;
          if (isComposingEvent(event.nativeEvent)) return;
          if (event.key === "Escape") requestClose();
          if (!preview && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            save();
          }
        },
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { id: hintId, className: "skw-sr-only", children: t("resizeSheetHint") }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-sheet-head", children: draft.id ? t("edit") : t("new") }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-sheet-body", "data-fill": "true", onDoubleClick: enterEditor, children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "input",
              {
                className: "skw-input",
                value: draft.title,
                placeholder: t("titlePlaceholder"),
                maxLength: LIMITS.title,
                style: preview ? hiddenField : void 0,
                onChange: (event) => onChange({ title: event.target.value }),
                "aria-label": t("titlePlaceholder")
              }
            ),
            preview && draft.title.trim() !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h3", { className: "skw-sheet-read-title", children: draft.title }),
            preview && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-preview-box skw-preview-fill", title: t("editorPreviewHint"), children: draft.body.trim() === "" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-preview-empty", children: t("bodyPlaceholder") }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Markdown, { source: draft.body }) }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              MarkdownEditor,
              {
                value: draft.body,
                fill: true,
                hidden: preview,
                t,
                onChange: (body) => onChange({ body }),
                onSave: save,
                onEscape: requestClose,
                maxLength: LIMITS.body,
                placeholder: t("bodyPlaceholder"),
                label: t("bodyPlaceholder"),
                locale: locale.toLowerCase().startsWith("zh") ? "zh" : "en",
                disabled: busy
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "input",
              {
                className: "skw-input",
                value: draft.tags,
                placeholder: t("tagsPlaceholder"),
                style: preview ? hiddenField : void 0,
                onChange: (event) => onChange({ tags: event.target.value }),
                "aria-label": t("tagsPlaceholder")
              }
            ),
            preview && draft.tags.trim() !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-sheet-read-tags", children: draft.tags }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-sheet-row", style: preview ? hiddenField : void 0, children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-swatches", role: "group", "aria-label": t("colorLabel"), children: SWATCHES.map((swatch) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "button",
                {
                  type: "button",
                  className: "skw-swatch",
                  "data-on": draft.color === swatch.key,
                  style: { background: swatch.css },
                  "aria-label": swatch.key,
                  "aria-pressed": draft.color === swatch.key,
                  onClick: () => onChange({ color: swatch.key })
                },
                swatch.key
              )) }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-sizes", role: "group", "aria-label": t("widthLabel"), children: WIDTH_CYCLE.map((width) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                "button",
                {
                  type: "button",
                  className: "skw-size",
                  "data-on": draft.width === width,
                  "aria-pressed": draft.width === width,
                  onClick: () => onChange({ width }),
                  children: t(`width_${width}`)
                },
                width
              )) })
            ] }),
            draft.id !== null && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-related", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-related-head", children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("relatedNotes") }),
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
                /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("button", { className: "skw-related-add", type: "button", onClick: onAddRelated, disabled: busy, children: [
                  "+ ",
                  t("addRelated")
                ] })
              ] }),
              related.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-related-empty", children: t("noRelated") }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-related-list", children: related.map(({ note, label }) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "skw-related-chip", "data-color": note.color, children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                  "button",
                  {
                    className: "skw-related-open",
                    type: "button",
                    title: note.title || plainTextSummary(note.body, 80),
                    onClick: () => navigateRelated(note),
                    children: note.title || plainTextSummary(note.body, 40)
                  }
                ),
                label !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-related-label", children: label }),
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                  "button",
                  {
                    className: "skw-related-remove",
                    type: "button",
                    "aria-label": t("disconnect"),
                    title: t("disconnect"),
                    onClick: () => onRemoveRelated(note),
                    disabled: busy,
                    children: "\xD7"
                  }
                )
              ] }, note.id)) })
            ] }),
            error !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-error", role: "alert", children: error })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-sheet-foot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-hint", "data-status": status, children: preview ? status === "saved" ? t("editorSaved") : "" : status === "saving" ? t("editorSaving") : status === "saved" ? t("editorSaved") : dirty ? t("editorUnsaved") : t("saveHint") }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
            preview ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn", type: "button", onClick: requestClose, disabled: busy, children: t("close") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn skw-btn-primary", type: "button", onClick: () => setPreview(false), disabled: busy, children: t("edit") })
            ] }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn", type: "button", onClick: requestClose, disabled: busy, children: t("cancel") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn skw-btn-quiet", type: "button", onClick: () => setPreview(true), disabled: busy, children: t("editorPreview") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn skw-btn-primary", type: "button", onClick: save, disabled: busy, children: t("save") })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "div",
            {
              className: "skw-sheet-grip",
              role: "separator",
              "aria-label": t("resizeSheet"),
              "aria-valuenow": sheet.size.width,
              "aria-valuemin": sheet.bounds.min.width,
              "aria-valuemax": sheet.bounds.max.width,
              "aria-valuetext": `${sheet.size.width}\xD7${sheet.size.height}px`,
              "aria-describedby": hintId,
              tabIndex: 0,
              title: t("resizeSheetHint"),
              ...sheet.grip,
              children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: "10", height: "10", viewBox: "0 0 10 10", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M9 1 1 9M9 5 5 9", stroke: "currentColor", strokeWidth: "1.2", strokeLinecap: "round" }) })
            }
          )
        ]
      }
    ),
    confirmDiscard && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      ConfirmDialog,
      {
        title: t("discardDraft"),
        message: t("discardDraft"),
        confirmLabel: t("discard"),
        cancelLabel: t("keepEditing"),
        busy: false,
        onConfirm: () => {
          setConfirmDiscard(false);
          const target = pendingNavigate;
          setPendingNavigate(null);
          if (target !== null) onNavigateRelated(target);
          else onCancel();
        },
        onCancel: () => {
          setConfirmDiscard(false);
          setPendingNavigate(null);
        }
      }
    )
  ] });
}
function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  busy,
  onConfirm,
  onCancel
}) {
  const cancelRef = (0, import_react5.useRef)(null);
  (0, import_react5.useEffect)(() => {
    const previous = typeof document === "undefined" ? null : document.activeElement;
    cancelRef.current?.focus();
    return () => {
      if (previous !== null && typeof previous.focus === "function") previous.focus();
    };
  }, []);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    "div",
    {
      className: "skw-scrim",
      role: "presentation",
      onMouseDown: (event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
        "div",
        {
          className: "skw-sheet",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": title,
          style: { width: "min(420px, 100%)" },
          onKeyDown: (event) => {
            if (event.repeat) return;
            if (event.key === "Escape" && !busy) {
              event.stopPropagation();
              onCancel();
            }
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-sheet-head", children: title }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-sheet-body", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { style: { margin: 0 }, children: message }) }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-sheet-foot", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { ref: cancelRef, className: "skw-btn", type: "button", onClick: onCancel, disabled: busy, children: cancelLabel }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn skw-btn-danger", type: "button", onClick: onConfirm, disabled: busy, children: confirmLabel })
            ] })
          ]
        }
      )
    }
  );
}
var NoteCard = (0, import_react5.memo)(function NoteCard2({
  note,
  index,
  surface,
  t,
  locale,
  actions,
  arrived = false,
  tone = "normal",
  linkCount = 0
}) {
  const layout = layoutOf(note, index);
  const metaIssue = note.metaError === void 0 ? void 0 : note.metaError.startsWith("newer-schema") ? "newer" : note.metaError;
  const style = surface === "canvas" ? {
    left: `${layout.x}px`,
    top: `${layout.y}px`,
    width: `${WIDTH_PX[layout.width]}px`,
    // The HEIGHT is the Host's own estimate, not a CSS max-height.
    //
    // This is what makes the packer's geometry exact: the collision check runs
    // on `estimateHeight`, so unless the rendered box is that same height, a
    // card whose content renders taller than its estimate overlaps its
    // neighbour — which is precisely the residual overlap this fixes (a code
    // block's padding and border are not something a line count can see).
    height: `${estimateHeight(note, layout.width)}px`,
    transform: `rotate(${layout.rotate}deg)`
  } : {};
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    "article",
    {
      className: "skw-note",
      "data-note-id": note.id,
      "data-color": note.color,
      "data-pinned": note.pinned,
      "data-archived": note.archived,
      "data-width": layout.width,
      "data-arrived": arrived,
      "data-tone": tone,
      style,
      "aria-label": linkCount > 0 ? `${note.title || plainTextSummary(note.body, 60)}, ${t("linksCount", { count: linkCount })}` : note.title || plainTextSummary(note.body, 60),
      tabIndex: 0,
      onPointerDown: (event) => actions.drag(note, event),
      onClick: (event) => {
        if (surface !== "canvas") return;
        if (event.target instanceof HTMLElement && event.target.closest("button") !== null) return;
        actions.select(note);
      },
      onDoubleClick: () => actions.edit(note),
      onKeyDown: (event) => {
        if (isComposingEvent(event)) return;
        if ((event.key === "l" || event.key === "L") && !event.metaKey && !event.ctrlKey && !event.altKey) {
          event.preventDefault();
          actions.openLinkPicker(note);
          return;
        }
        if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
          event.preventDefault();
          actions.edit(note);
        }
      },
      children: [
        surface === "canvas" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            className: "skw-link-handle",
            type: "button",
            title: t("linkTo"),
            "aria-label": t("linkTo"),
            onPointerDown: (event) => {
              event.stopPropagation();
              actions.linkDrag(note, event);
            },
            onClick: (event) => {
              event.stopPropagation();
              actions.openLinkPicker(note);
            },
            onDoubleClick: (event) => event.stopPropagation(),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "12", height: "12", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "7", cy: "12", r: "3.2", stroke: "currentColor", strokeWidth: "1.7" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "17", cy: "12", r: "3.2", stroke: "currentColor", strokeWidth: "1.7" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M10.2 12h3.6", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round" })
            ] })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-note-bar", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-note-dot", "aria-hidden": "true" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-note-tools", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                className: "skw-icon-btn",
                type: "button",
                title: note.pinned ? t("unpin") : t("pin"),
                "data-on": note.pinned,
                "aria-label": note.pinned ? t("unpin") : t("pin"),
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => actions.patch(note, { pinned: !note.pinned }),
                children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-pin", "aria-hidden": "true", children: note.pinned ? "\u2605" : "\u2606" })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                className: "skw-icon-btn",
                type: "button",
                title: t("resize"),
                "aria-label": t("resize"),
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => actions.resize(note, WIDTH_CYCLE[(WIDTH_CYCLE.indexOf(layout.width) + 1) % WIDTH_CYCLE.length] ?? "md"),
                children: "\u2922"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                className: "skw-icon-btn",
                type: "button",
                title: t("edit"),
                "aria-label": t("edit"),
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => actions.edit(note),
                children: "\u270E"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                className: "skw-icon-btn",
                type: "button",
                title: note.archived ? t("restore") : t("archive"),
                "aria-label": note.archived ? t("restore") : t("archive"),
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => actions.patch(note, { archived: !note.archived }),
                children: note.archived ? "\u21A9" : "\u25A4"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                className: "skw-icon-btn",
                type: "button",
                title: t("delete"),
                "aria-label": t("delete"),
                onPointerDown: (event) => event.stopPropagation(),
                onClick: () => actions.remove(note),
                children: "\u2715"
              }
            )
          ] })
        ] }),
        note.title !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-note-head", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-note-title", children: note.title }) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-note-body is-clamped", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Markdown, { source: note.body, compact: true }) }),
        note.tags.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-note-tags", children: note.tags.map((tag) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "skw-tag", children: [
          "#",
          tag
        ] }, tag)) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-note-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: formatTime(note.updatedAt, locale) }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
          linkCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "skw-note-links", title: t("linksCount", { count: linkCount }), "aria-hidden": "true", children: [
            "\u2194 ",
            linkCount
          ] }),
          metaIssue !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-note-badge", "data-warn": "true", title: metaIssue, children: metaIssue === "newer" ? t("metaErrorNewer") : t("metaErrorBadge") }),
          note.archived && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-note-badge", children: t("archive") }),
          note.pinned && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "skw-note-badge", "aria-hidden": "true", children: [
            "\u2605 ",
            t("pin")
          ] })
        ] })
      ]
    }
  );
});
function NoteRow({ note, t, locale, linkCount = 0, onEdit }) {
  const summary = plainTextSummary(note.body, 80);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("button", { className: "skw-row", type: "button", "data-color": note.color, "data-archived": note.archived, onClick: () => onEdit(note), children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-row-dot", "aria-hidden": "true" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-row-title", children: note.title || summary }),
    note.tags.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-row-tags", children: note.tags.map((tag) => `#${tag}`).join(" ") }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-spacer" }),
    linkCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "skw-row-link", title: t("linksCount", { count: linkCount }), "aria-hidden": "true", children: [
      "\u2194 ",
      linkCount
    ] }),
    note.pinned && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-row-badge", "aria-hidden": "true", children: "\u2605" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-row-time", children: formatTime(note.updatedAt, locale) })
  ] });
}
function WallPage({ api, locale, t }) {
  const [notes, setNotes] = (0, import_react5.useState)([]);
  const [links, setLinks] = (0, import_react5.useState)([]);
  const [selection, setSelection] = (0, import_react5.useState)(null);
  const [linkPicker, setLinkPicker] = (0, import_react5.useState)(null);
  const [linkMode, setLinkMode] = (0, import_react5.useState)(false);
  const [counts, setCounts] = (0, import_react5.useState)({ total: 0, live: 0, archived: 0 });
  const [filter, setFilter] = (0, import_react5.useState)("all");
  const [sort, setSort] = (0, import_react5.useState)("pinned");
  const [view, setView] = (0, import_react5.useState)("canvas");
  const [query, setQuery] = (0, import_react5.useState)("");
  const [showArchived, setShowArchived] = (0, import_react5.useState)(false);
  const [loading, setLoading] = (0, import_react5.useState)(true);
  const [busy, setBusy] = (0, import_react5.useState)(false);
  const [error, setError] = (0, import_react5.useState)("");
  const [draft, setDraft] = (0, import_react5.useState)(null);
  const [draftError, setDraftError] = (0, import_react5.useState)("");
  const [draftStatus, setDraftStatus] = (0, import_react5.useState)("idle");
  const [notesDir, setNotesDir] = (0, import_react5.useState)("");
  const [confirming, setConfirming] = (0, import_react5.useState)(null);
  const [zoom, setZoom] = (0, import_react5.useState)(1);
  const [viewportTick, setViewportTick] = (0, import_react5.useState)(0);
  const [capture, setCapture] = (0, import_react5.useState)("");
  const [arrivedId, setArrivedId] = (0, import_react5.useState)(null);
  const [menuOpen, setMenuOpen] = (0, import_react5.useState)(false);
  const [, setLocaleRevision] = (0, import_react5.useState)(0);
  const alive = (0, import_react5.useRef)(true);
  const life = (0, import_react5.useRef)(new AbortController());
  const sequence = (0, import_react5.useRef)(0);
  const inFlight = (0, import_react5.useRef)(false);
  const queue = (0, import_react5.useRef)(Promise.resolve());
  const revision = (0, import_react5.useRef)(0);
  const draftOpen = (0, import_react5.useRef)(false);
  const viewportRefCurrent = (0, import_react5.useRef)(null);
  const worldRef = (0, import_react5.useRef)(null);
  const centreRef = (0, import_react5.useRef)(null);
  const menuRef = (0, import_react5.useRef)(null);
  const dockRef = (0, import_react5.useRef)(null);
  const detachWheel = (0, import_react5.useRef)(null);
  const camera = (0, import_react5.useRef)({ zoom: 1, panX: 0, panY: 0 });
  const centreRequest = (0, import_react5.useRef)(true);
  const drag = (0, import_react5.useRef)(null);
  const pan = (0, import_react5.useRef)(null);
  const ignoreCardClick = (0, import_react5.useRef)(false);
  const ignoreCanvasClick = (0, import_react5.useRef)(false);
  const ignoreHandleClick = (0, import_react5.useRef)(false);
  const linkModeRef = (0, import_react5.useRef)(false);
  const linkDrag = (0, import_react5.useRef)(null);
  const pendingSvgRef = (0, import_react5.useRef)(null);
  const pendingPathRef = (0, import_react5.useRef)(null);
  const cardBoxesRef = (0, import_react5.useRef)(/* @__PURE__ */ new Map());
  const live = (0, import_react5.useRef)({ mutate: (_run) => {
  } });
  live.current.mutate = (run) => {
    void mutate(run);
  };
  const activeLocale = locale.getSnapshot().active;
  linkModeRef.current = linkMode && view === "canvas";
  (0, import_react5.useEffect)(() => {
    if (view !== "canvas" && linkMode) setLinkMode(false);
  }, [view, linkMode]);
  draftOpen.current = draft !== null;
  const stableIndex = (0, import_react5.useMemo)(() => {
    const map = /* @__PURE__ */ new Map();
    notes.forEach((note, index) => map.set(note.id, index));
    return map;
  }, [notes]);
  const indexOf = (note) => stableIndex.get(note.id) ?? 0;
  (0, import_react5.useEffect)(() => {
    const unsubscribe = locale.subscribe(() => {
      if (alive.current) setLocaleRevision((value) => value + 1);
    });
    return unsubscribe;
  }, [locale]);
  (0, import_react5.useEffect)(() => {
    if (!menuOpen) return;
    const onPointerDown = (event) => {
      const node = menuRef.current;
      if (node !== null && event.target instanceof Node && node.contains(event.target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);
  const reload = (0, import_react5.useMemo)(() => async (options) => {
    const seq = ++sequence.current;
    setLoading(true);
    try {
      const snapshot = await api.list(options.includeArchived, options.sort, life.current.signal);
      if (alive.current && seq === sequence.current) {
        setNotes((previous) => reconcileNotes(previous, snapshot.notes));
        setLinks(snapshot.links);
        setCounts(snapshot.counts);
        if (snapshot.revision > 0) revision.current = snapshot.revision;
        if (snapshot.notesDir !== "") setNotesDir(snapshot.notesDir);
        if (options.clearError !== false) setError("");
        return true;
      }
      return false;
    } catch (cause) {
      if (alive.current && seq === sequence.current && !life.current.signal.aborted) setError(errorText(cause, t));
      return false;
    } finally {
      if (alive.current && seq === sequence.current) setLoading(false);
    }
  }, [api, t]);
  const includeArchived = showArchived || filter === "archived";
  (0, import_react5.useEffect)(() => {
    alive.current = true;
    life.current = new AbortController();
    void reload({ includeArchived, sort });
    return () => {
      alive.current = false;
      life.current.abort();
      sequence.current += 1;
    };
  }, [reload, includeArchived, sort]);
  (0, import_react5.useEffect)(() => {
    let timer = 0;
    const check = async () => {
      if (!alive.current || life.current.signal.aborted) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (inFlight.current) return;
      try {
        const next = await api.revision(life.current.signal);
        if (!alive.current) return;
        if (next === -1 || next !== revision.current) {
          await reload({ includeArchived, sort, clearError: false });
        }
      } catch {
      }
    };
    const onFocus = () => {
      void check();
    };
    const onVisible = () => {
      if (!document.hidden) void check();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    timer = window.setInterval(() => {
      void check();
    }, REFRESH_MS);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, [api, reload, includeArchived, sort]);
  function mutate(run) {
    queue.current = queue.current.then(async () => {
      if (!alive.current) return;
      inFlight.current = true;
      setBusy(true);
      setError("");
      try {
        await run();
      } catch (cause) {
        if (alive.current && !life.current.signal.aborted) {
          const message = errorText(cause, t);
          if (draftOpen.current) {
            setDraftError(message);
            setDraftStatus("failed");
          } else {
            setError(message);
          }
        }
      } finally {
        if (alive.current) {
          await reload({ includeArchived, sort, clearError: false }).catch(() => {
          });
          setBusy(false);
        }
        inFlight.current = false;
      }
    });
    return queue.current.then(() => true, () => false);
  }
  async function tidyWall(group = false) {
    const ran = await mutate(async () => {
      await api.arrange(life.current.signal, group ? { centreReserve: CENTRE_RESERVE, group: true } : { centreReserve: CENTRE_RESERVE });
    });
    if (!ran) return;
    await new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
    if (!alive.current) return;
    centreRequest.current = true;
    setViewportTick((value) => value + 1);
  }
  function openComposer(note) {
    setDraftError("");
    setDraftStatus("idle");
    setDraft(note ? { id: note.id, title: note.title, body: note.body, tags: formatTags(note.tags), color: note.color, width: layoutOf(note, 0).width } : { id: null, title: "", body: "", tags: "", color: "yellow", width: "md" });
  }
  async function saveDraft() {
    if (!draft || inFlight.current) return;
    const body = draft.body;
    if (draft.id === null && body.trim() === "") {
      setDraftError(t("emptyBody"));
      setDraftStatus("failed");
      return;
    }
    setDraftError("");
    setDraftStatus("saving");
    inFlight.current = true;
    await mutate(async () => {
      const tags = parseTags(draft.tags);
      if (draft.id === null) {
        const note = await api.create(
          { body, title: draft.title.trim(), tags, color: draft.color },
          life.current.signal,
          { centreReserve: centreReserve() }
        );
        const placed = note.layout ?? layoutOf(note, notes.length);
        if (placed.width !== draft.width) {
          await api.move(note.id, { ...placed, width: draft.width }, life.current.signal);
        }
        arrival.current = { id: note.id, token: Date.now() };
        setArrivedId(note.id);
        setDraft(null);
        setDraftStatus("idle");
      } else {
        await api.update(draft.id, { body, title: draft.title.trim(), tags, color: draft.color }, life.current.signal);
        const current = notes.find((note) => note.id === draft.id);
        if (current !== void 0) {
          const layout = layoutOf(current, stableIndex.get(current.id) ?? 0);
          if (layout.width !== draft.width) await api.move(current.id, { ...layout, width: draft.width }, life.current.signal);
        }
        setDraftStatus("saved");
      }
    });
  }
  function createLink(from, to) {
    setLinkPicker(null);
    setSelection({ kind: "note", id: from.id });
    const key = edgeKey(from.id, to.id);
    setLinks((previous) => previous.some((link) => edgeKey(link.from, link.to) === key) ? previous : [...previous, { from: from.id, to: to.id }]);
    void mutate(async () => {
      await api.link(from.id, to.id, void 0, life.current.signal);
    });
  }
  function disconnectLink(link) {
    const key = edgeKey(link.from, link.to);
    setLinks((previous) => previous.filter((candidate) => edgeKey(candidate.from, candidate.to) !== key));
    setSelection(null);
    void mutate(async () => {
      await api.unlink(link.from, link.to, life.current.signal);
    });
  }
  const visible = (0, import_react5.useMemo)(() => {
    const needle = query.trim().toLowerCase();
    return notes.filter((note) => {
      if (filter === "archived" && !note.archived) return false;
      if (filter === "pinned" && !note.pinned) return false;
      if (filter === "all" && note.archived && !showArchived) return false;
      if (needle === "") return true;
      return `${note.title} ${note.body} ${note.tags.join(" ")}`.toLowerCase().includes(needle);
    });
  }, [notes, filter, query, showArchived]);
  const archivedCount = counts.archived;
  const visibleLinks = (0, import_react5.useMemo)(() => {
    const ids = new Set(visible.map((note) => note.id));
    return links.filter((link) => ids.has(link.from) && ids.has(link.to));
  }, [links, visible]);
  const cardBoxes = (0, import_react5.useMemo)(() => {
    const boxes = /* @__PURE__ */ new Map();
    for (const note of visible) {
      boxes.set(note.id, cardBoxOf(note, layoutOf(note, stableIndex.get(note.id) ?? 0)));
    }
    return boxes;
  }, [visible, stableIndex]);
  cardBoxesRef.current = cardBoxes;
  const linkDegrees = (0, import_react5.useMemo)(() => {
    const degrees = /* @__PURE__ */ new Map();
    for (const link of links) {
      degrees.set(link.from, (degrees.get(link.from) ?? 0) + 1);
      degrees.set(link.to, (degrees.get(link.to) ?? 0) + 1);
    }
    return degrees;
  }, [links]);
  const noteTitles = (0, import_react5.useMemo)(() => {
    const titles = /* @__PURE__ */ new Map();
    for (const note of notes) titles.set(note.id, note.title || plainTextSummary(note.body, 40));
    return titles;
  }, [notes]);
  const draftId = draft === null ? null : draft.id;
  const relatedForDraft = (0, import_react5.useMemo)(() => {
    if (draftId === null) return [];
    const byId = new Map(notes.map((note) => [note.id, note]));
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const link of links) {
      const other = link.from === draftId ? link.to : link.to === draftId ? link.from : null;
      if (other === null || other === draftId || seen.has(other)) continue;
      const note = byId.get(other);
      if (note === void 0) continue;
      seen.add(other);
      result.push(link.label === void 0 ? { note } : { note, label: link.label });
    }
    return result.sort((left, right) => left.note.id < right.note.id ? -1 : left.note.id > right.note.id ? 1 : 0);
  }, [draftId, links, notes]);
  function openRelatedNote(note) {
    openComposer(note);
  }
  function addRelatedFromComposer() {
    if (draftId === null) return;
    const source = notes.find((note) => note.id === draftId);
    if (source !== void 0) setLinkPicker(source);
  }
  function removeRelatedFromComposer(target) {
    if (draftId === null) return;
    const key = edgeKey(draftId, target.id);
    setLinks((previous) => previous.filter((link) => edgeKey(link.from, link.to) !== key));
    void mutate(async () => {
      await api.unlink(draftId, target.id, life.current.signal);
    });
  }
  const selectedNoteId = selection?.kind === "note" && visible.some((note) => note.id === selection.id) ? selection.id : null;
  const selectedLink = (0, import_react5.useMemo)(() => {
    if (selection?.kind !== "link") return null;
    return visibleLinks.find((link) => edgeKey(link.from, link.to) === selection.key) ?? null;
  }, [selection, visibleLinks]);
  const relatedIds = (0, import_react5.useMemo)(() => {
    const related = /* @__PURE__ */ new Set();
    if (selectedNoteId !== null) {
      for (const link of visibleLinks) {
        if (link.from === selectedNoteId) related.add(link.to);
        else if (link.to === selectedNoteId) related.add(link.from);
      }
    } else if (selectedLink !== null) {
      related.add(selectedLink.from);
      related.add(selectedLink.to);
    }
    return related;
  }, [selectedNoteId, selectedLink, visibleLinks]);
  const relatedVisible = selectedLink !== null || selectedNoteId !== null && relatedIds.size > 0;
  const focusKey = selectedLink === null ? null : edgeKey(selectedLink.from, selectedLink.to);
  const toneOf = (noteId) => {
    if (selectedLink !== null) {
      return noteId === selectedLink.from || noteId === selectedLink.to ? "related" : "dim";
    }
    if (selectedNoteId !== null) {
      if (noteId === selectedNoteId) return "focus";
      if (relatedIds.has(noteId)) return "related";
      return relatedVisible ? "dim" : "normal";
    }
    return "normal";
  };
  (0, import_react5.useEffect)(() => {
    if (selection === null) return;
    if (selection.kind === "note") {
      if (!visible.some((note) => note.id === selection.id)) setSelection(null);
      return;
    }
    if (!visibleLinks.some((link) => edgeKey(link.from, link.to) === selection.key)) setSelection(null);
  }, [selection, visible, visibleLinks]);
  (0, import_react5.useEffect)(() => {
    if (view !== "canvas" && selection !== null) setSelection(null);
  }, [view, selection]);
  (0, import_react5.useEffect)(() => {
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (event.target instanceof HTMLElement) {
        if (event.target.closest('input, textarea, [contenteditable="true"], .skw-scrim') !== null) return;
      }
      setSelection(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  (0, import_react5.useEffect)(() => {
    if (selectedLink === null) return;
    const onKeyDown = (event) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (event.target instanceof HTMLElement) {
        if (event.target.closest('input, textarea, [contenteditable="true"], .skw-scrim') !== null) return;
      }
      event.preventDefault();
      const target = selectedLink;
      const key = edgeKey(target.from, target.to);
      setLinks((previous) => previous.filter((link) => edgeKey(link.from, link.to) !== key));
      setSelection(null);
      live.current.mutate(async () => {
        await api.unlink(target.from, target.to, life.current.signal);
      });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedLink, api]);
  const greeting = (0, import_react5.useMemo)(() => {
    const hour = (/* @__PURE__ */ new Date()).getHours();
    const key = hour < 5 ? "greetNight" : hour < 12 ? "greetMorning" : hour < 18 ? "greetAfternoon" : "greetEvening";
    return t(key);
  }, [t, activeLocale]);
  const emptyCopy = filter === "archived" ? t("emptyArchived") : query.trim() !== "" ? t("noResults") : counts.total > 0 && counts.archived === counts.total ? t("emptyAllArchived") : t("empty");
  const wallBounds = (0, import_react5.useMemo)(() => {
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const note of visible) {
      const layout = layoutOf(note, indexOf(note));
      const width = WIDTH_PX[layout.width];
      const height = estimateHeight(note, layout.width);
      const box = rotatedExtent(width, height, layout.rotate);
      const centreX = layout.x + width / 2;
      const centreY = layout.y + height / 2;
      minX = Math.min(minX, centreX - box.width / 2);
      maxX = Math.max(maxX, centreX + box.width / 2);
      minY = Math.min(minY, centreY - box.height / 2);
      maxY = Math.max(maxY, centreY + box.height / 2);
      sumX += centreX;
      sumY += centreY;
      count += 1;
    }
    if (count === 0) return { centre: { x: 0, y: 0 }, width: 0, height: 0 };
    return {
      // The bounding box's middle, not the centroid: "frame the whole wall" means
      // the wall's outer edges are equidistant from the viewport edges, and only
      // the box middle guarantees that. A lopsided two-card wall has a centroid
      // far from its visual middle, which left one card half off screen.
      centre: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
      width: maxX - minX,
      height: maxY - minY
    };
  }, [visible, stableIndex]);
  const wallCentre = wallBounds.centre;
  const boundsRef = (0, import_react5.useRef)(wallBounds);
  boundsRef.current = wallBounds;
  const hasNotes = visible.length > 0;
  const applyCamera = (0, import_react5.useCallback)(() => {
    const current = camera.current;
    const world = worldRef.current;
    const viewport = viewportRefCurrent.current;
    if (world !== null) world.style.transform = `translate3d(${current.panX}px, ${current.panY}px, 0) scale(${current.zoom})`;
    const centre = centreRef.current;
    if (centre !== null) centre.style.transform = "translate(-50%, -50%)";
    if (viewport !== null) {
      viewport.style.backgroundSize = `${DOT_PITCH * current.zoom}px ${DOT_PITCH * current.zoom}px`;
      viewport.style.backgroundPosition = `${current.panX}px ${current.panY}px`;
    }
  }, []);
  const tween = (0, import_react5.useRef)(0);
  const stopTween = (0, import_react5.useCallback)(() => {
    if (tween.current !== 0) {
      cancelAnimationFrame(tween.current);
      tween.current = 0;
    }
  }, []);
  const glideCameraTo = (0, import_react5.useCallback)((zoomTarget, panX, panY) => {
    const target = clampZoom(zoomTarget);
    const to = { zoom: target, panX, panY };
    stopTween();
    const from = { ...camera.current };
    if (typeof requestAnimationFrame !== "function") {
      camera.current = { ...to };
      setZoom(to.zoom);
      applyCamera();
      return;
    }
    const started = performance.now();
    const frame = (now) => {
      const progress = Math.min(1, (now - started) / REVEAL_MS);
      const eased = 1 - (1 - progress) ** 3;
      camera.current = {
        zoom: from.zoom + (to.zoom - from.zoom) * eased,
        panX: from.panX + (to.panX - from.panX) * eased,
        panY: from.panY + (to.panY - from.panY) * eased
      };
      applyCamera();
      if (progress < 1) {
        tween.current = requestAnimationFrame(frame);
        return;
      }
      tween.current = 0;
      camera.current = { ...to };
      setZoom(to.zoom);
      applyCamera();
    };
    tween.current = requestAnimationFrame(frame);
    setZoom(to.zoom);
  }, [applyCamera, stopTween]);
  const glideTo = (0, import_react5.useCallback)((zoomTarget, worldX, worldY) => {
    const viewport = viewportRefCurrent.current;
    if (viewport === null) return;
    const target = clampZoom(zoomTarget);
    glideCameraTo(target, viewport.clientWidth / 2 - worldX * target, viewport.clientHeight / 2 - worldY * target);
  }, [glideCameraTo]);
  const centreOn = (0, import_react5.useCallback)((worldX, worldY) => {
    stopTween();
    const viewport = viewportRefCurrent.current;
    const current = camera.current;
    if (viewport !== null) {
      const dock = dockRef.current;
      const bottomInset = dock === null ? 0 : dock.offsetHeight + 24;
      current.panX = viewport.clientWidth / 2 - worldX * current.zoom;
      current.panY = (viewport.clientHeight - bottomInset) / 2 - worldY * current.zoom;
    }
    applyCamera();
  }, [applyCamera, stopTween]);
  const zoomTo = (0, import_react5.useCallback)((next, anchor) => {
    const viewport = viewportRefCurrent.current;
    const current = camera.current;
    const target = clampZoom(next);
    if (viewport === null) {
      current.zoom = target;
      setZoom(target);
      return;
    }
    const ax = anchor?.x ?? viewport.clientWidth / 2;
    const ay = anchor?.y ?? viewport.clientHeight / 2;
    const worldX = (ax - current.panX) / current.zoom;
    const worldY = (ay - current.panY) / current.zoom;
    current.zoom = target;
    current.panX = ax - worldX * target;
    current.panY = ay - worldY * target;
    setZoom(target);
    applyCamera();
  }, [applyCamera]);
  const fitWall = (0, import_react5.useCallback)(() => {
    const viewport = viewportRefCurrent.current;
    if (viewport === null) return;
    const availableWidth = viewport.clientWidth || 960;
    const availableHeight = viewport.clientHeight || 640;
    const world = worldRef.current;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    if (world !== null) {
      for (const node of world.querySelectorAll(".skw-note")) {
        const x = node.offsetLeft;
        const y = node.offsetTop;
        const width = node.offsetWidth;
        const height = node.offsetHeight;
        if (width === 0 || height === 0) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x + width);
        maxY = Math.max(maxY, y + height);
      }
    }
    const measured = Number.isFinite(minX) && Number.isFinite(minY) && maxX > minX;
    const bounds = boundsRef.current;
    const boxWidth = measured ? maxX - minX : bounds.width;
    const boxHeight = measured ? maxY - minY : bounds.height;
    const centreX = measured ? (minX + maxX) / 2 : bounds.centre.x;
    const centreY = measured ? (minY + maxY) / 2 : bounds.centre.y;
    const margin = 48;
    const dock = dockRef.current;
    const bottomInset = dock === null ? 0 : dock.offsetHeight + 24;
    const usableHeight = Math.max(120, availableHeight - margin - bottomInset);
    const fit = Math.min(
      (availableWidth - margin * 2) / Math.max(1, boxWidth),
      usableHeight / Math.max(1, boxHeight)
    );
    const FIT_FLOOR = 0.42;
    const target = clampZoom(Math.min(1, Math.max(FIT_FLOOR, fit)));
    camera.current.zoom = target;
    setZoom(target);
    centreOn(centreX, centreY);
  }, [centreOn]);
  const resetView = (0, import_react5.useCallback)(() => {
    fitWall();
  }, [fitWall]);
  const centreReserve = (0, import_react5.useCallback)(() => {
    const base = CENTRE_RESERVE;
    const viewport = viewportRefCurrent.current;
    const centre = centreRef.current;
    if (viewport === null || centre === null) return base;
    const view2 = viewport.getBoundingClientRect();
    const block = centre.getBoundingClientRect();
    if (view2.width === 0 || view2.height === 0 || block.width === 0 || block.height === 0) return base;
    const zoomNow = camera.current.zoom;
    const screenX = block.left + block.width / 2 - view2.left;
    const screenY = block.top + block.height / 2 - view2.top;
    return {
      x: (screenX - camera.current.panX) / zoomNow,
      y: (screenY - camera.current.panY) / zoomNow,
      halfWidth: base.halfWidth,
      halfHeight: base.halfHeight
    };
  }, []);
  const revealBox = (0, import_react5.useCallback)((box) => {
    const viewport = viewportRefCurrent.current;
    if (viewport === null) return;
    const width = viewport.clientWidth || 960;
    const height = viewport.clientHeight || 640;
    const margin = 72;
    const dock = dockRef.current;
    const bottomInset = dock === null ? 0 : dock.offsetHeight + 24;
    const usableBottom = height - margin - bottomInset;
    const view2 = viewport.getBoundingClientRect();
    const centre = centreRef.current;
    const blockRect = centre === null ? null : centre.getBoundingClientRect();
    const fieldX = blockRect === null ? width / 2 : blockRect.left + blockRect.width / 2 - view2.left;
    const fieldY = blockRect === null ? height / 2 : blockRect.top + blockRect.height / 2 - view2.top;
    const measured = blockRect !== null && blockRect.width > 0 && blockRect.height > 0;
    const halfW = measured ? blockRect.width / 2 : CENTRE_RESERVE.halfWidth * camera.current.zoom;
    const halfH = measured ? blockRect.height / 2 : CENTRE_RESERVE.halfHeight * camera.current.zoom;
    const cardX = box.x + box.width / 2;
    const cardY = box.y + box.height / 2;
    const screenX = cardX * camera.current.zoom + camera.current.panX;
    const screenY = cardY * camera.current.zoom + camera.current.panY;
    const fitsAt = (x, y2, zoom2) => x - box.width * zoom2 / 2 >= margin && x + box.width * zoom2 / 2 <= width - margin && y2 - box.height * zoom2 / 2 >= margin && y2 + box.height * zoom2 / 2 <= usableBottom;
    const hiddenAt = (x, y2, zoom2) => x - box.width * zoom2 / 2 < fieldX + halfW && x + box.width * zoom2 / 2 > fieldX - halfW && y2 - box.height * zoom2 / 2 < fieldY + halfH && y2 + box.height * zoom2 / 2 > fieldY - halfH;
    if (fitsAt(screenX, screenY, camera.current.zoom) && !hiddenAt(screenX, screenY, camera.current.zoom)) return;
    const gap = 26;
    for (let step = 0; step <= 8; step += 1) {
      const zoom2 = step === 0 ? camera.current.zoom : Math.max(ZOOM_MIN, camera.current.zoom * 0.88 ** step);
      const halfCardW = box.width * zoom2 / 2;
      const halfCardH = box.height * zoom2 / 2;
      const candidates = [
        { x: fieldX, y: fieldY - halfH - gap - halfCardH },
        { x: fieldX, y: fieldY + halfH + gap + halfCardH },
        { x: fieldX - halfW - gap - halfCardW, y: fieldY },
        { x: fieldX + halfW + gap + halfCardW, y: fieldY }
      ];
      let best = null;
      for (const candidate of candidates) {
        if (!fitsAt(candidate.x, candidate.y, zoom2)) continue;
        if (hiddenAt(candidate.x, candidate.y, zoom2)) continue;
        const cost = Math.hypot(candidate.x - screenX, candidate.y - screenY);
        if (best === null || cost < best.cost) best = { x: candidate.x, y: candidate.y, zoom: zoom2, cost };
      }
      if (best !== null) {
        glideCameraTo(best.zoom, best.x - cardX * best.zoom, best.y - cardY * best.zoom);
        return;
      }
      if (zoom2 <= ZOOM_MIN) break;
    }
    const targetZoom = Math.max(ZOOM_MIN, Math.min(
      camera.current.zoom,
      (width - margin * 2) / Math.max(1, box.width),
      (usableBottom - margin) / Math.max(1, box.height)
    ));
    const y = fieldY + halfH + gap + box.height * targetZoom / 2;
    glideCameraTo(targetZoom, width / 2 - cardX * targetZoom, y - cardY * targetZoom);
  }, [glideCameraTo]);
  const arrival = (0, import_react5.useRef)(null);
  (0, import_react5.useEffect)(() => {
    const pending = arrival.current;
    if (pending === null) return;
    const note = notes.find((candidate) => candidate.id === pending.id);
    if (note === void 0) return;
    arrival.current = null;
    const layout = layoutOf(note, stableIndex.get(note.id) ?? 0);
    const frame = requestAnimationFrame(() => {
      if (!alive.current) return;
      revealBox(footprintOf(note, layout));
    });
    const timer = setTimeout(() => {
      if (alive.current) setArrivedId((current) => current === pending.id ? null : current);
    }, ARRIVAL_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [notes]);
  const onWheel = (0, import_react5.useCallback)((event) => {
    const node = viewportRefCurrent.current;
    if (node === null) return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      zoomTo(camera.current.zoom - event.deltaY * 22e-4, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      return;
    }
    event.preventDefault();
    camera.current.panX -= event.deltaX * WHEEL_PAN;
    camera.current.panY -= event.deltaY * WHEEL_PAN;
    applyCamera();
  }, [applyCamera, zoomTo]);
  const bindViewport = (0, import_react5.useCallback)((node) => {
    viewportRefCurrent.current = node;
    detachWheel.current?.();
    detachWheel.current = null;
    if (node === null) return;
    node.addEventListener("wheel", onWheel, { passive: false });
    detachWheel.current = () => node.removeEventListener("wheel", onWheel);
  }, [onWheel]);
  (0, import_react5.useEffect)(() => {
    const node = viewportRefCurrent.current;
    if (node === null) return;
    detachWheel.current?.();
    node.addEventListener("wheel", onWheel, { passive: false });
    detachWheel.current = () => node.removeEventListener("wheel", onWheel);
  }, [onWheel]);
  (0, import_react5.useEffect)(() => {
    const node = viewportRefCurrent.current;
    if (node === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (drag.current !== null || pan.current !== null) return;
      centreRequest.current = true;
      setViewportTick((value) => value + 1);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [view]);
  (0, import_react5.useLayoutEffect)(() => {
    if (view !== "canvas") {
      centreRequest.current = true;
      return;
    }
    if (viewportRefCurrent.current === null) return;
    if (centreRequest.current) {
      centreRequest.current = false;
      fitWall();
      return;
    }
    applyCamera();
  }, [applyCamera, fitWall, view, viewportTick, hasNotes]);
  function startLinkDrag(note, event) {
    if (event.button !== 0 || event.isPrimary === false || linkDrag.current !== null) return;
    const box = cardBoxes.get(note.id);
    if (box === void 0) return;
    const node = event.currentTarget;
    linkDrag.current = {
      pointerId: event.pointerId,
      fromId: note.id,
      fromBox: box,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      targetId: null,
      frame: 0,
      node
    };
    viewportRefCurrent.current?.setAttribute("data-linking", "true");
    try {
      node.setPointerCapture?.(event.pointerId);
    } catch {
    }
  }
  function openLinkPicker(note) {
    if (ignoreHandleClick.current) return;
    setLinkPicker(note);
  }
  function startDrag(note, event) {
    if (event.button !== 0 || event.isPrimary === false) return;
    if (event.shiftKey || linkModeRef.current) {
      startLinkDrag(note, event);
      return;
    }
    const layout = layoutOf(note, indexOf(note));
    const node = event.currentTarget;
    node.setAttribute("data-dragging", "true");
    worldRef.current?.setAttribute("data-links-faded", "true");
    drag.current = {
      id: note.id,
      note,
      pointerId: event.pointerId,
      node,
      startX: event.clientX,
      startY: event.clientY,
      originX: layout.x,
      originY: layout.y,
      rotate: layout.rotate,
      width: layout.width,
      moved: false,
      captured: false,
      frame: 0,
      lastX: event.clientX,
      lastY: event.clientY
    };
    try {
      node.setPointerCapture?.(event.pointerId);
      drag.current.captured = true;
    } catch {
    }
  }
  function startPan(event) {
    if (event.button !== 0 || event.isPrimary === false) return;
    const target = event.target;
    if (target !== null && target.closest(".skw-note") !== null) return;
    const node = viewportRefCurrent.current;
    if (node === null) return;
    node.setAttribute("data-panning", "true");
    pan.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: camera.current.panX,
      originY: camera.current.panY,
      node,
      frame: 0,
      lastX: event.clientX,
      lastY: event.clientY
    };
  }
  (0, import_react5.useEffect)(() => {
    const worldPointFromClient = (clientX, clientY) => {
      const viewport = viewportRefCurrent.current;
      if (viewport === null) return { x: 0, y: 0 };
      const rect = viewport.getBoundingClientRect();
      return {
        x: (clientX - rect.left - camera.current.panX) / camera.current.zoom,
        y: (clientY - rect.top - camera.current.panY) / camera.current.zoom
      };
    };
    const clearLinkTarget = () => {
      document.querySelector('.skw-note[data-link-target="true"]')?.removeAttribute("data-link-target");
    };
    const hidePendingLink = () => {
      const svg = pendingSvgRef.current;
      if (svg !== null) svg.style.display = "none";
    };
    const num = (value) => (Math.round(value * 100) / 100).toString();
    const paintLinkDrag = (current) => {
      current.frame = 0;
      if (!current.moved) return;
      const world = worldPointFromClient(current.lastX, current.lastY);
      const element = typeof document.elementFromPoint === "function" ? document.elementFromPoint(current.lastX, current.lastY) : null;
      const card = element instanceof Element ? element.closest(".skw-note") : null;
      const candidate = card?.getAttribute("data-note-id") ?? null;
      const targetId = candidate !== null && candidate !== current.fromId && cardBoxesRef.current.has(candidate) ? candidate : null;
      if (targetId !== current.targetId) {
        clearLinkTarget();
        current.targetId = targetId;
        if (targetId !== null) {
          document.querySelector(`.skw-note[data-note-id="${targetId}"]`)?.setAttribute("data-link-target", "true");
        }
      }
      const svg = pendingSvgRef.current;
      const path = pendingPathRef.current;
      if (svg === null || path === null) return;
      const targetBox = targetId === null ? null : cardBoxesRef.current.get(targetId);
      let geometry;
      if (targetBox === void 0 || targetBox === null) {
        const start = boundaryPoint(current.fromBox, world.x, world.y, 6);
        const dx = world.x - start.x;
        const dy = world.y - start.y;
        const distance = Math.hypot(dx, dy) || 1;
        const bend = curvatureOf(`pending:${current.fromId}`, distance);
        const control = {
          x: (start.x + world.x) / 2 - dy / distance * bend,
          y: (start.y + world.y) / 2 + dx / distance * bend
        };
        const mid = {
          x: 0.25 * start.x + 0.5 * control.x + 0.25 * world.x,
          y: 0.25 * start.y + 0.5 * control.y + 0.25 * world.y
        };
        geometry = {
          key: `pending:${current.fromId}`,
          start,
          end: world,
          control,
          mid,
          d: `M ${num(start.x)} ${num(start.y)} Q ${num(control.x)} ${num(control.y)} ${num(world.x)} ${num(world.y)}`
        };
      } else {
        geometry = linkGeometry(current.fromBox, targetBox, edgeKey(current.fromId, targetId));
      }
      const bounds = linkBounds([geometry], 16);
      if (bounds === null) return;
      const zoomNow = Math.max(0.1, camera.current.zoom);
      path.setAttribute("stroke-width", (1.6 / zoomNow).toString());
      path.setAttribute("stroke-dasharray", `${(4 / zoomNow).toString()} ${(3 / zoomNow).toString()}`);
      path.setAttribute("d", geometry.d);
      svg.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
      svg.style.left = `${bounds.x}px`;
      svg.style.top = `${bounds.y}px`;
      svg.style.width = `${bounds.width}px`;
      svg.style.height = `${bounds.height}px`;
      svg.style.display = "block";
    };
    const endLinkDrag = (current) => {
      if (current.frame !== 0) {
        cancelAnimationFrame(current.frame);
        current.frame = 0;
      }
      clearLinkTarget();
      hidePendingLink();
      viewportRefCurrent.current?.removeAttribute("data-linking");
      if (current.node !== null) {
        try {
          current.node.releasePointerCapture?.(current.pointerId);
        } catch {
        }
      }
    };
    const paintDrag = (current) => {
      current.frame = 0;
      const node = current.node;
      if (node === null) return;
      const zoomNow = camera.current.zoom;
      const dx = (current.lastX - current.startX) / zoomNow;
      const dy = (current.lastY - current.startY) / zoomNow;
      node.style.transform = `translate3d(${dx}px, ${dy}px, 0) rotate(${current.rotate}deg)`;
    };
    const paintPan = (current) => {
      current.frame = 0;
      camera.current.panX = current.originX + (current.lastX - current.startX);
      camera.current.panY = current.originY + (current.lastY - current.startY);
      applyCamera();
    };
    const move = (event) => {
      const linking = linkDrag.current;
      if (linking !== null && event.pointerId === linking.pointerId) {
        linking.lastX = event.clientX;
        linking.lastY = event.clientY;
        if (!linking.moved) {
          if (Math.hypot(event.clientX - linking.startX, event.clientY - linking.startY) < LINK_DRAG_THRESHOLD) return;
          linking.moved = true;
        }
        if (linking.frame === 0) linking.frame = requestAnimationFrame(() => paintLinkDrag(linking));
        return;
      }
      const current = drag.current;
      if (current !== null && event.pointerId === current.pointerId) {
        current.lastX = event.clientX;
        current.lastY = event.clientY;
        if (!current.moved) {
          if (Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < DRAG_THRESHOLD) return;
          current.moved = true;
        }
        if (current.frame === 0) current.frame = requestAnimationFrame(() => paintDrag(current));
        return;
      }
      const panning = pan.current;
      if (panning !== null && event.pointerId === panning.pointerId) {
        panning.lastX = event.clientX;
        panning.lastY = event.clientY;
        if (panning.frame === 0) panning.frame = requestAnimationFrame(() => paintPan(panning));
      }
    };
    const finish = (event) => {
      const linking = linkDrag.current;
      if (linking !== null && event.pointerId === linking.pointerId) {
        linkDrag.current = null;
        linking.lastX = event.clientX;
        linking.lastY = event.clientY;
        if (linking.frame !== 0) {
          cancelAnimationFrame(linking.frame);
          linking.frame = 0;
        }
        paintLinkDrag(linking);
        const targetId = linking.targetId;
        const moved = linking.moved;
        const cancelled = event.type === "pointercancel";
        endLinkDrag(linking);
        if (!moved || cancelled) return;
        ignoreHandleClick.current = true;
        ignoreCardClick.current = true;
        ignoreCanvasClick.current = true;
        setTimeout(() => {
          ignoreHandleClick.current = false;
          ignoreCardClick.current = false;
          ignoreCanvasClick.current = false;
        }, 0);
        if (targetId === null) return;
        const from = linking.fromId;
        const key = edgeKey(from, targetId);
        setLinks((previous) => previous.some((link) => edgeKey(link.from, link.to) === key) ? previous : [...previous, { from, to: targetId }]);
        live.current.mutate(async () => {
          await api.link(from, targetId, void 0, life.current.signal);
        });
        return;
      }
      const panning = pan.current;
      if (panning !== null && event.pointerId === panning.pointerId) {
        pan.current = null;
        if (Math.hypot(panning.lastX - panning.startX, panning.lastY - panning.startY) >= DRAG_THRESHOLD) {
          ignoreCanvasClick.current = true;
          setTimeout(() => {
            ignoreCanvasClick.current = false;
          }, 0);
        }
        if (panning.frame !== 0) {
          cancelAnimationFrame(panning.frame);
          panning.frame = 0;
          camera.current.panX = panning.originX + (panning.lastX - panning.startX);
          camera.current.panY = panning.originY + (panning.lastY - panning.startY);
          applyCamera();
        }
        panning.node?.removeAttribute("data-panning");
      }
      const current = drag.current;
      if (current === null || event.pointerId !== current.pointerId) return;
      drag.current = null;
      if (current.frame !== 0) cancelAnimationFrame(current.frame);
      const node = current.node;
      const zoomNow = camera.current.zoom;
      const release = () => {
        if (current.captured) {
          try {
            node?.releasePointerCapture?.(event.pointerId);
          } catch {
          }
        }
      };
      if (!current.moved) {
        node?.removeAttribute("data-dragging");
        worldRef.current?.removeAttribute("data-links-faded");
        if (node !== null) node.style.transform = `rotate(${current.rotate}deg)`;
        release();
        return;
      }
      ignoreCardClick.current = true;
      setTimeout(() => {
        ignoreCardClick.current = false;
      }, 0);
      const dx = (current.lastX - current.startX) / zoomNow;
      const dy = (current.lastY - current.startY) / zoomNow;
      const layout = pushOutOfReserve(
        current.note,
        clampLayout({ x: current.originX + dx, y: current.originY + dy, rotate: current.rotate, width: current.width }),
        centreReserve()
      );
      if (node !== null) {
        node.removeAttribute("data-dragging");
        worldRef.current?.removeAttribute("data-links-faded");
        node.style.transform = `rotate(${current.rotate}deg)`;
        node.style.left = `${layout.x}px`;
        node.style.top = `${layout.y}px`;
        release();
      }
      setNotes((previous) => previous.map((note) => note.id === current.id ? { ...note, layout } : note));
      live.current.mutate(async () => {
        await api.move(current.id, layout, life.current.signal);
      });
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      const linking = linkDrag.current;
      if (linking !== null) {
        linkDrag.current = null;
        endLinkDrag(linking);
        return;
      }
      if (linkModeRef.current && document.querySelector(".skw-sheet") === null) setLinkMode(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      const pending = drag.current;
      if (pending !== null && pending.frame !== 0) cancelAnimationFrame(pending.frame);
      const pendingPan = pan.current;
      if (pendingPan !== null && pendingPan.frame !== 0) cancelAnimationFrame(pendingPan.frame);
      pan.current?.node?.removeAttribute("data-panning");
      const pendingLink = linkDrag.current;
      if (pendingLink !== null) endLinkDrag(pendingLink);
    };
  }, [api, applyCamera]);
  const latestActions = (0, import_react5.useRef)(null);
  latestActions.current = {
    edit: openComposer,
    patch: (note, patch) => {
      void mutate(async () => {
        await api.update(note.id, patch, life.current.signal);
      });
    },
    remove: (note) => setConfirming(note),
    resize: (note, width) => {
      void mutate(async () => {
        const current = notes.find((candidate) => candidate.id === note.id);
        if (current !== void 0) await api.move(note.id, { ...layoutOf(current, stableIndex.get(current.id) ?? 0), width }, life.current.signal);
      });
    },
    drag: startDrag,
    select: (note) => {
      if (ignoreCardClick.current) return;
      setSelection({ kind: "note", id: note.id });
    },
    linkDrag: startLinkDrag,
    openLinkPicker
  };
  const actions = (0, import_react5.useMemo)(() => ({
    edit: (note) => latestActions.current?.edit(note),
    patch: (note, patch) => latestActions.current?.patch(note, patch),
    remove: (note) => latestActions.current?.remove(note),
    resize: (note, width) => latestActions.current?.resize(note, width),
    drag: (note, event) => latestActions.current?.drag(note, event),
    select: (note) => latestActions.current?.select(note),
    linkDrag: (note, event) => latestActions.current?.linkDrag(note, event),
    openLinkPicker: (note) => latestActions.current?.openLinkPicker(note)
  }), []);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "skw-page", "aria-label": t("title"), children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("style", { children: WALL_CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("style", { children: EDITOR_CSS }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-body", "data-view": view, children: [
      error !== "" && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("p", { className: "skw-error", role: "alert", children: [
        error,
        " ",
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-btn skw-btn-quiet", type: "button", onClick: () => void reload({ includeArchived, sort }), children: t("retry") })
      ] }),
      loading && notes.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-empty", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { children: t("loading") }) }) : view === "list" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-list", children: [
        visible.map((note) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(NoteRow, { note, t, locale: activeLocale, linkCount: linkDegrees.get(note.id) ?? 0, onEdit: openComposer }, note.id)),
        visible.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-list-empty", children: emptyCopy })
      ] }) : view === "grid" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-grid", children: [
        visible.map((note) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          NoteCard,
          {
            note,
            index: indexOf(note),
            surface: "grid",
            t,
            locale: activeLocale,
            actions,
            linkCount: linkDegrees.get(note.id) ?? 0
          },
          note.id
        )),
        visible.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-list-empty", children: emptyCopy })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
        "div",
        {
          ref: bindViewport,
          className: "skw-canvas",
          "data-zoomed": zoom !== 1,
          "data-link-mode": linkMode ? "true" : void 0,
          onPointerDown: startPan,
          onClick: (event) => {
            if (ignoreCanvasClick.current) return;
            const target = event.target;
            if (target !== null && target.closest(".skw-note, .skw-links, .skw-centre") !== null) return;
            setSelection(null);
          },
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { ref: worldRef, className: "skw-world", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { ref: pendingSvgRef, className: "skw-link-pending", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { ref: pendingPathRef, className: "skw-link-line" }) }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                LinkLayer,
                {
                  links: visibleLinks,
                  boxes: cardBoxes,
                  zoom,
                  focusId: selectedNoteId,
                  focusKey,
                  dimmed: relatedVisible,
                  titles: noteTitles,
                  onSelect: (key) => setSelection({ kind: "link", key })
                }
              ),
              visible.map((note) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                NoteCard,
                {
                  note,
                  index: indexOf(note),
                  surface: "canvas",
                  t,
                  locale: activeLocale,
                  actions,
                  arrived: note.id === arrivedId,
                  tone: toneOf(note.id),
                  linkCount: linkDegrees.get(note.id) ?? 0
                },
                note.id
              ))
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-centre", ref: centreRef, "aria-hidden": false, children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-centre-hello", children: greeting }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "skw-centre-tally", "data-empty": visible.length === 0, children: visible.length === 0 ? emptyCopy : t("centreTally", { count: counts.live, archived: counts.archived }) }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
                "form",
                {
                  className: "skw-capture",
                  onSubmit: (event) => {
                    event.preventDefault();
                    const body = capture.trim();
                    if (body === "" || busy) return;
                    void mutate(async () => {
                      const note = await api.create({ body }, life.current.signal, { centreReserve: centreReserve() });
                      arrival.current = { id: note.id, token: Date.now() };
                      setArrivedId(note.id);
                      setCapture("");
                    });
                  },
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-capture-icon", "aria-hidden": "true", children: "\u270E" }),
                    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                      "input",
                      {
                        className: "skw-capture-input",
                        value: capture,
                        placeholder: t("capturePlaceholder"),
                        "aria-label": t("capturePlaceholder"),
                        maxLength: LIMITS.body,
                        onChange: (event) => setCapture(event.target.value)
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-capture-go", type: "submit", disabled: busy || capture.trim() === "", "aria-label": t("captureGo"), children: "\u21B5" })
                  ]
                }
              )
            ] }),
            linkMode && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-link-mode-hint", role: "status", onPointerDown: (event) => event.stopPropagation(), children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: t("linkModeHint") }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", onClick: () => setLinkMode(false), children: t("linkModeExit") })
            ] })
          ]
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-dock", ref: dockRef, role: "toolbar", "aria-label": t("title"), children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-search-wrap", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-search-icon", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "13", height: "13", viewBox: "0 0 24 24", fill: "none", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "10.5", cy: "10.5", r: "6.2", stroke: "currentColor", strokeWidth: "1.8" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M15.4 15.4L20 20", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "input",
          {
            className: "skw-search",
            type: "search",
            value: query,
            placeholder: t("search"),
            "aria-label": t("search"),
            onChange: (event) => setQuery(event.target.value)
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-seg", role: "group", "aria-label": t("filters"), children: ["all", "pinned", "archived"].map((key) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          "data-on": filter === key,
          onClick: () => setFilter(key),
          title: key === "all" ? t("all") : key === "pinned" ? t("pin") : t("archive"),
          children: key === "all" ? t("all") : key === "pinned" ? t("pin") : t("archive")
        },
        key
      )) }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-seg skw-seg-icons", role: "group", "aria-label": t("viewLabel"), children: ["canvas", "grid", "list"].map((mode) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "button",
        {
          type: "button",
          "data-on": view === mode,
          onClick: () => setView(mode),
          "aria-label": t(`view_${mode}`),
          title: t(`view_${mode}`),
          "aria-pressed": view === mode,
          children: mode === "canvas" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "3", y: "4", width: "8", height: "7", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "13", y: "7", width: "8", height: "6", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "6", y: "14", width: "8", height: "6", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" })
          ] }) : mode === "grid" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "3.5", y: "3.5", width: "7", height: "7", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "13.5", y: "3.5", width: "7", height: "7", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "3.5", y: "13.5", width: "7", height: "7", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "13.5", y: "13.5", width: "7", height: "7", rx: "1.6", stroke: "currentColor", strokeWidth: "1.7" })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M4 6.5h16M4 12h16M4 17.5h11", stroke: "currentColor", strokeWidth: "1.8", strokeLinecap: "round" }) })
        },
        mode
      )) }),
      view === "canvas" && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-dock-zoom", role: "group", "aria-label": t("zoomLabel"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "button",
            {
              className: "skw-camera-btn",
              type: "button",
              "aria-label": t("zoomOut"),
              title: t("zoomOut"),
              onClick: () => zoomTo(camera.current.zoom - 0.15),
              children: "\u2212"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
            "button",
            {
              className: "skw-camera-value",
              type: "button",
              "aria-label": t("zoomReset"),
              title: t("zoomReset"),
              onClick: resetView,
              children: [
                Math.round(zoom * 100),
                "%"
              ]
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "button",
            {
              className: "skw-camera-btn",
              type: "button",
              "aria-label": t("zoomIn"),
              title: t("zoomIn"),
              onClick: () => zoomTo(camera.current.zoom + 0.15),
              children: "+"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "button",
            {
              className: "skw-camera-btn",
              type: "button",
              "aria-label": t("arrange"),
              title: t("arrange"),
              disabled: busy || visible.length === 0,
              onClick: () => void tidyWall(),
              children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
                  "path",
                  {
                    d: "M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9L12 3.5Z",
                    stroke: "currentColor",
                    strokeWidth: "1.6",
                    strokeLinejoin: "round"
                  }
                ),
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M18.5 16.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z", fill: "currentColor" })
              ] })
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            className: "skw-camera-btn skw-dock-link",
            type: "button",
            "data-on": linkMode,
            "aria-label": t("linkMode"),
            title: t("linkMode"),
            "aria-pressed": linkMode,
            onClick: () => setLinkMode((value) => !value),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "6.5", cy: "12", r: "2.8", stroke: "currentColor", strokeWidth: "1.7" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "17.5", cy: "12", r: "2.8", stroke: "currentColor", strokeWidth: "1.7" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "M9.3 12h5.4", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round" })
            ] })
          }
        )
      ] }),
      selectedLink !== null && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            className: "skw-dock-disconnect",
            type: "button",
            title: t("disconnect"),
            onClick: () => disconnectLink(selectedLink),
            children: t("disconnect")
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-dock-divider", "aria-hidden": "true" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-menu-wrap", ref: menuRef, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            className: "skw-camera-btn",
            type: "button",
            "data-on": menuOpen,
            "aria-label": t("more"),
            title: t("more"),
            "aria-expanded": menuOpen,
            "aria-haspopup": "menu",
            onClick: () => setMenuOpen((value) => !value),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: "14", height: "14", viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", children: [
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "6", cy: "12", r: "1.6", fill: "currentColor" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "12", cy: "12", r: "1.6", fill: "currentColor" }),
              /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "18", cy: "12", r: "1.6", fill: "currentColor" })
            ] })
          }
        ),
        menuOpen && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "skw-menu", role: "menu", "aria-label": t("more"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-menu-label", children: t("sortLabel") }),
          ["pinned", "created", "updated"].map((key) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
            "button",
            {
              type: "button",
              role: "menuitemradio",
              "aria-checked": sort === key,
              "data-on": sort === key,
              onClick: () => {
                setSort(key);
                setMenuOpen(false);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-menu-tick", "aria-hidden": "true", children: sort === key ? "\u2713" : "" }),
                key === "pinned" ? t("sortPinned") : key === "created" ? t("sortCreated") : t("sortUpdated")
              ]
            },
            key
          )),
          links.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_jsx_runtime5.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-menu-rule", role: "separator" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
              "button",
              {
                type: "button",
                role: "menuitem",
                disabled: busy,
                onClick: () => {
                  setMenuOpen(false);
                  void tidyWall(true);
                },
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-menu-tick", "aria-hidden": "true" }),
                  t("arrangeGrouped")
                ]
              }
            )
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "skw-menu-rule", role: "separator" }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
            "button",
            {
              type: "button",
              role: "menuitemcheckbox",
              "aria-checked": showArchived,
              "data-on": showArchived,
              onClick: () => setShowArchived((value) => !value),
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-menu-tick", "aria-hidden": "true", children: showArchived ? "\u2713" : "" }),
                showArchived ? t("hideArchived") : t("showArchived")
              ]
            }
          ),
          archivedCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
            "button",
            {
              type: "button",
              role: "menuitem",
              className: "skw-menu-danger",
              disabled: busy,
              onClick: () => {
                setMenuOpen(false);
                setConfirming("clear");
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-menu-tick", "aria-hidden": "true" }),
                t("clearArchived")
              ]
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "skw-count", children: t("count", { count: visible.length }) }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { className: "skw-dock-new", type: "button", onClick: () => openComposer(), disabled: busy, "aria-label": t("new"), title: t("new"), children: "+" })
    ] }),
    draft && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      Composer,
      {
        draft,
        t,
        locale: activeLocale,
        busy,
        error: draftError,
        status: draftStatus,
        related: relatedForDraft,
        onAddRelated: addRelatedFromComposer,
        onRemoveRelated: removeRelatedFromComposer,
        onNavigateRelated: openRelatedNote,
        onChange: (patch) => setDraft((current) => current === null ? current : { ...current, ...patch }),
        onSave: () => void saveDraft(),
        onCancel: () => {
          if (!busy) {
            setDraft(null);
            setDraftError("");
          }
        }
      },
      draft.id ?? "new"
    ),
    linkPicker !== null && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      LinkPicker,
      {
        source: linkPicker,
        notes: visible.filter((note) => note.id !== linkPicker.id),
        t,
        onPick: (target) => createLink(linkPicker, target),
        onClose: () => setLinkPicker(null)
      }
    ),
    confirming !== null && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      ConfirmDialog,
      {
        title: confirming === "clear" ? t("clearArchived") : t("delete"),
        message: confirming === "clear" ? t("confirmClear") : t("confirmDelete"),
        confirmLabel: t("delete"),
        cancelLabel: t("cancel"),
        busy,
        onConfirm: () => {
          const target = confirming;
          setConfirming(null);
          void mutate(async () => {
            if (target === "clear") await api.clearArchived(life.current.signal);
            else await api.remove([target.id], life.current.signal);
          });
        },
        onCancel: () => setConfirming(null)
      }
    )
  ] });
}
function errorText(cause, t) {
  if (cause instanceof ActionError) {
    const known = {
      "sticky-wall/empty-body": "emptyBody",
      "sticky-wall/wall-full": "wallFull",
      "sticky-wall/body-too-long": "tooLong",
      "sticky-wall/title-too-long": "tooLong"
    };
    const key = known[cause.code];
    return key === void 0 ? cause.message : t(key);
  }
  return cause instanceof Error ? cause.message : String(cause);
}

// src/client/index.tsx
var import_jsx_runtime6 = require("react/jsx-runtime");
var inject = ["slots", "locale", "connection"];
var SIDEBAR_SLOT = "sidebar.panellist";
var MAIN_SLOT = "main";
function registerDictionaries(ctx) {
  try {
    return ctx.locale.register(NAMESPACE, { zh: { ...zh }, en: { ...en } });
  } catch {
    return void 0;
  }
}
function apply(ctx) {
  const lifetime = new AbortController();
  const t = ctx.locale.bind(NAMESPACE);
  const api = createApi(ctx.connection, lifetime.signal);
  ctx.effect(() => {
    const disposeDictionary = registerDictionaries(ctx);
    return () => {
      lifetime.abort();
      try {
        disposeDictionary?.();
      } catch {
      }
    };
  }, "skillre-sticky-wall client lifetime");
  ctx.effect(
    () => ctx.slots.inject(
      SIDEBAR_SLOT,
      () => ctx.slots.register({ name: SIDEBAR_SLOT, id: PANEL_ID, order: 30, label: () => t("nav") }, SidebarGlyph)
    ),
    "skillre-sticky-wall sidebar entry"
  );
  ctx.effect(
    () => ctx.slots.inject(MAIN_SLOT, () => ctx.slots.register({ name: MAIN_SLOT, key: PANEL_ID }, () => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(WallPage, { api, locale: ctx.locale, t }))),
    "skillre-sticky-wall wall page"
  );
}

		return module.exports;
	}
});
