import {
  KnxCatalogSection,
  KnxProjectHardware2Program,
  KnxProjectHardwareEntry,
  KnxProjectHardwareProduct,
} from "./types";

// Merging of manufacturer catalogs (`Hardware.xml` / `Catalog.xml` / `Baggages.xml`) on `.knxprod` import.
// Both the parsed objects and the stored XML follow the same rule: what the project already holds is never
// modified, and only the entries it lacks are added, at any depth.

const CRLF = "\r\n";

// ============================================================================
// 1. Parsed objects
// ============================================================================

function addMissingById<T extends { id: string }>(existing: T[], incoming: readonly T[]): number {
  const ids = new Set(existing.map(({ id }) => id));
  let added = 0;
  for (const item of incoming) {
    if (ids.has(item.id)) continue;
    ids.add(item.id);
    existing.push(item);
    added++;
  }
  return added;
}

export interface KnxHardwareMergeResult {
  addedHardwareCount: number;
  addedProductCount: number;
  addedProgramCount: number;
}

/**
 * Adds to `existing` the hardware it lacks. Hardware already present receives its missing products and
 * `Hardware2Program` links, e.g. those of a newer application version of the same device.
 */
export function mergeHardwareEntries(
  existing: KnxProjectHardwareEntry[],
  incoming: readonly KnxProjectHardwareEntry[],
): KnxHardwareMergeResult {
  const byId = new Map(existing.map((hw) => [hw.id, hw]));
  const result: KnxHardwareMergeResult = { addedHardwareCount: 0, addedProductCount: 0, addedProgramCount: 0 };
  for (const hw of incoming) {
    const current = byId.get(hw.id);
    if (!current) {
      byId.set(hw.id, hw);
      existing.push(hw);
      result.addedHardwareCount++;
      result.addedProductCount += hw.products.length;
      result.addedProgramCount += hw.hardware2Programs.length;
      continue;
    }
    result.addedProductCount += addMissingById<KnxProjectHardwareProduct>(current.products, hw.products);
    result.addedProgramCount += addMissingById<KnxProjectHardware2Program>(
      current.hardware2Programs,
      hw.hardware2Programs,
    );
  }
  return result;
}

/** Adds to `existing` the catalog sections it lacks and, inside shared ones, their missing items and subsections. */
export function mergeCatalogSections(existing: KnxCatalogSection[], incoming: readonly KnxCatalogSection[]): void {
  const byId = new Map(existing.map((section) => [section.id, section]));
  for (const section of incoming) {
    const current = byId.get(section.id);
    if (!current) {
      byId.set(section.id, section);
      existing.push(section);
      continue;
    }
    addMissingById(current.items, section.items);
    mergeCatalogSections(current.sections, section.sections);
  }
}

// ============================================================================
// 2. Stored XML
// ============================================================================

interface XmlElement {
  tag: string;
  openTag: string;
  start: number;
  /** End of the opening tag */
  contentStart: number;
  /** Start of the closing tag; equals `contentStart` when self-closing */
  contentEnd: number;
  end: number;
}

/** Child elements to merge, in schema order. Without `key`, the element appears once per parent. */
interface XmlMergeRule {
  tag: string;
  key?: string;
  /** Omitted when an element already present must be left untouched */
  children?: XmlMergeRule[];
}

interface XmlEdit {
  start: number;
  end: number;
  text: string;
}

/** Direct child elements within `xml[from, to)`. */
function listChildElements(xml: string, from: number, to: number): XmlElement[] {
  // Attribute values may contain a literal ">", so quoted strings are consumed whole
  const tokenRe =
    /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<(\/?)([^\s<>"'/!?]+)(?:[^<>"']|"[^"]*"|'[^']*')*>/g;
  tokenRe.lastIndex = from;
  const children: XmlElement[] = [];
  let depth = 0;
  let current: XmlElement | null = null;
  let token: RegExpExecArray | null;
  while ((token = tokenRe.exec(xml)) !== null && token.index < to) {
    const [raw, slash, tag] = token;
    if (!tag) continue;
    const end = token.index + raw.length;
    if (slash) {
      depth--;
      if (depth === 0 && current) {
        current.contentEnd = token.index;
        current.end = end;
        children.push(current);
        current = null;
      }
      continue;
    }
    const selfClosing = raw.endsWith("/>");
    if (depth === 0) {
      current = { tag, openTag: raw, start: token.index, contentStart: end, contentEnd: end, end };
      if (selfClosing) {
        children.push(current);
        current = null;
      }
    }
    if (!selfClosing) depth++;
  }
  return children;
}

function readAttribute(openTag: string, name: string): string | undefined {
  const attributeRe = /([^\s=<>"'/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attributeRe.exec(openTag)) !== null) {
    if (match[1] === name) return match[2] ?? match[3];
  }
  return undefined;
}

/** Whitespace between the start of the line and `position`, or `""` when there is something else in between. */
function indentationAt(xml: string, position: number): string {
  const lineStart = xml.lastIndexOf("\n", position - 1) + 1;
  const prefix = xml.slice(lineStart, position);
  return /^[ \t]*$/.test(prefix) ? prefix : "";
}

/** Collects in `edits` what `target` needs to also contain the children of `source`. */
function collectMissingChildren(
  targetXml: string,
  target: Omit<XmlElement, "tag" | "openTag"> & { tag?: string; openTag?: string },
  sourceXml: string,
  source: { contentStart: number; contentEnd: number },
  rules: readonly XmlMergeRule[],
  edits: XmlEdit[],
): void {
  const targetChildren = listChildElements(targetXml, target.contentStart, target.contentEnd);
  const sourceChildren = listChildElements(sourceXml, source.contentStart, source.contentEnd);
  const orderOf = (tag: string) => rules.findIndex((rule) => rule.tag === tag);
  const missing: { order: number; raw: string }[] = [];

  rules.forEach((rule, order) => {
    const keyOf = (element: XmlElement) => (rule.key ? readAttribute(element.openTag, rule.key) : "");
    const present = new Map<string, XmlElement | null>();
    for (const child of targetChildren) {
      const key = child.tag === rule.tag ? keyOf(child) : undefined;
      if (key !== undefined && !present.has(key)) present.set(key, child);
    }
    for (const child of sourceChildren) {
      const key = child.tag === rule.tag ? keyOf(child) : undefined;
      if (key === undefined) continue;
      const match = present.get(key);
      if (match) {
        if (rule.children) collectMissingChildren(targetXml, match, sourceXml, child, rule.children, edits);
      } else if (match === undefined) {
        present.set(key, null);
        missing.push({ order, raw: sourceXml.slice(child.start, child.end) });
      }
    }
  });
  if (missing.length === 0) return;

  const parentIndent = indentationAt(targetXml, target.start);
  const childIndent =
    targetChildren.length > 0 ? indentationAt(targetXml, targetChildren[0].start) : `${parentIndent}  `;

  if (target.openTag?.endsWith("/>")) {
    const open = target.openTag.replace(/\s*\/>$/, ">");
    const content = missing.map(({ raw }) => `${CRLF}${childIndent}${raw}`).join("");
    edits.push({
      start: target.start,
      end: target.end,
      text: `${open}${content}${CRLF}${parentIndent}</${target.tag}>`,
    });
    return;
  }

  for (const { order, raw } of missing) {
    // Keep the schema order: go before the first sibling that must come later
    const next = targetChildren.findIndex((child) => orderOf(child.tag) > order);
    const previous = targetChildren[next === -1 ? targetChildren.length - 1 : next - 1];
    const position = previous?.end ?? target.contentStart;
    edits.push({ start: position, end: position, text: `${CRLF}${childIndent}${raw}` });
  }
}

const LANGUAGES_RULE: XmlMergeRule = {
  tag: "Languages",
  children: [
    {
      tag: "Language",
      key: "Identifier",
      children: [{ tag: "TranslationUnit", key: "RefId", children: [{ tag: "TranslationElement", key: "RefId" }] }],
    },
  ],
};

const CATALOG_SECTION_RULE: XmlMergeRule = { tag: "CatalogSection", key: "Id" };
CATALOG_SECTION_RULE.children = [CATALOG_SECTION_RULE, { tag: "CatalogItem", key: "Id" }];

/** What can be completed inside an item of each container that is already present */
const ITEM_RULES: Record<string, XmlMergeRule> = {
  Hardware: {
    tag: "Hardware",
    key: "Id",
    children: [
      { tag: "Products", children: [{ tag: "Product", key: "Id" }] },
      { tag: "Hardware2Programs", children: [{ tag: "Hardware2Program", key: "Id" }] },
    ],
  },
  CatalogSection: CATALOG_SECTION_RULE,
};

/**
 * Adds to a KNX manufacturer XML the `itemTag` elements of `containerTag` that only `incomingXml` has, together
 * with their translations. Hardware and catalog sections present in both are completed with their missing
 * products, `Hardware2Program` links, items and subsections; existing elements keep their exact content.
 */
export function mergeManufacturerContainerXml(
  existingXml: string,
  incomingXml: string,
  containerTag: string,
  itemTag: string,
): string {
  const rules: XmlMergeRule[] = [
    {
      tag: "KNX",
      children: [
        {
          tag: "ManufacturerData",
          children: [
            {
              tag: "Manufacturer",
              children: [
                { tag: containerTag, children: [ITEM_RULES[itemTag] ?? { tag: itemTag, key: "Id" }] },
                LANGUAGES_RULE,
              ],
            },
          ],
        },
      ],
    },
  ];
  const documentOf = (xml: string) => ({ start: 0, contentStart: 0, contentEnd: xml.length, end: xml.length });
  const edits: XmlEdit[] = [];
  collectMissingChildren(existingXml, documentOf(existingXml), incomingXml, documentOf(incomingXml), rules, edits);
  if (edits.length === 0) return existingXml;

  // Stable sort: elements inserted at the same position keep their order
  edits.sort((a, b) => a.start - b.start);
  let merged = "";
  let cursor = 0;
  for (const { start, end, text } of edits) {
    merged += existingXml.slice(cursor, start) + text;
    cursor = end;
  }
  return merged + existingXml.slice(cursor);
}
