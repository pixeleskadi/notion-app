// Every block type stores its content a little differently — some are a raw
// HTML string, others are an object with a specific shape. These helpers let
// the block menu convert between types and duplicate blocks without each
// block component needing to know about the others.

// Pull the editable HTML text out of a block's content, whatever shape it is.
export const extractHtml = (block) => {
  const c = block?.content;
  if (typeof c === "string") return c;
  if (c && typeof c === "object") {
    if (typeof c.text === "string") return c.text;
    if (typeof c.code === "string") return c.code;
  }
  return "";
};

const stripTags = (html) => (html || "").replace(/<[^>]+>/g, "").trim();

// Build the right content shape for a target block type, carrying over the
// existing text where it makes sense.
export const buildContentForType = (type, html) => {
  switch (type) {
    case "checklist":
      return { text: html, checked: false };
    case "toggle":
      return { text: html, open: true, children: [] };
    case "callout":
      return { text: html, icon: "💡" };
    case "quote":
      return html;
    case "equation":
      return { expression: stripTags(html) };
    case "focus_timer":
      return { minutes: 25 };
    case "columns":
      return {
        columns: [
          { id: crypto.randomUUID(), blocks: [], width: 1 },
          { id: crypto.randomUUID(), blocks: [], width: 1 },
        ],
      };
    case "file":
    case "audio":
    case "video":
    case "bookmark":
    case "embed":
    case "image":
      return { url: "", caption: "" };
    case "subpage":
    case "synced":
    case "toc":
    case "breadcrumb":
    case "inline_database":
      return {};
    case "code":
      return { code: stripTags(html), language: "javascript" };
    // text, heading1/2/3, bullet, numbered all just store the raw HTML string
    default:
      return html;
  }
};

// Block types that "Turn into" can convert between — simple, single-line-of-
// content blocks. Structural blocks (image, table, columns, subpage, etc.)
// aren't offered since converting into them needs real setup, not just a
// content copy — those are created fresh via "/" instead.
export const TURN_INTO_TYPES = [
  { type: "text", label: "Text" },
  { type: "heading1", label: "Heading 1" },
  { type: "heading2", label: "Heading 2" },
  { type: "heading3", label: "Heading 3" },
  { type: "bullet", label: "Bulleted list" },
  { type: "numbered", label: "Numbered list" },
  { type: "checklist", label: "To-do list" },
  { type: "toggle", label: "Toggle list" },
  { type: "quote", label: "Quote" },
  { type: "callout", label: "Callout" },
  { type: "code", label: "Code" },
];

// Background highlight colors for blocks — applied as a subtle full-width
// tint behind the block, matching Notion's "Color" menu.
export const BLOCK_COLORS = [
  {
    value: null,
    label: "Default",
    swatch: "bg-transparent border border-gray-300 dark:border-gray-600",
    classes: "",
  },
  {
    value: "gray",
    label: "Gray",
    swatch: "bg-gray-200 dark:bg-gray-600",
    classes: "bg-gray-100 dark:bg-gray-800/60",
  },
  {
    value: "brown",
    label: "Brown",
    swatch: "bg-[#e7d3c3] dark:bg-[#6b5341]",
    classes: "bg-[#f4ede4] dark:bg-[#3a2f26]",
  },
  {
    value: "orange",
    label: "Orange",
    swatch: "bg-orange-200 dark:bg-orange-700",
    classes: "bg-orange-50 dark:bg-orange-900/25",
  },
  {
    value: "yellow",
    label: "Yellow",
    swatch: "bg-yellow-200 dark:bg-yellow-600",
    classes: "bg-yellow-50 dark:bg-yellow-900/25",
  },
  {
    value: "green",
    label: "Green",
    swatch: "bg-green-200 dark:bg-green-700",
    classes: "bg-green-50 dark:bg-green-900/25",
  },
  {
    value: "blue",
    label: "Blue",
    swatch: "bg-blue-200 dark:bg-blue-700",
    classes: "bg-blue-50 dark:bg-blue-900/25",
  },
  {
    value: "purple",
    label: "Purple",
    swatch: "bg-purple-200 dark:bg-purple-700",
    classes: "bg-purple-50 dark:bg-purple-900/25",
  },
  {
    value: "pink",
    label: "Pink",
    swatch: "bg-pink-200 dark:bg-pink-700",
    classes: "bg-pink-50 dark:bg-pink-900/25",
  },
  {
    value: "red",
    label: "Red",
    swatch: "bg-red-200 dark:bg-red-700",
    classes: "bg-red-50 dark:bg-red-900/25",
  },
];

export const colorClasses = (color) =>
  BLOCK_COLORS.find((c) => c.value === color)?.classes || "";
