import path from "node:path";
import { Readable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import { ZipReader } from "./ZipReader";
import {
  FlagSetting,
  GroupObjectPriority,
  KnxAllocatorDef,
  KnxApplicationExtensionInfo,
  KnxApplicationOptions,
  KnxApplicationProgram,
  KnxAppLoadProcedure,
  KnxCalculationParamBinding,
  KnxCodeSegment,
  KnxComObjectDef,
  KnxComObjectRefDef,
  KnxDynamicNode,
  KnxEnumerationValue,
  KnxHardwareInfo,
  KnxHardwareProduct,
  KnxLdCtrlStep,
  KnxManagementModel,
  KnxMaskResource,
  KnxMaskVersion,
  KnxMasterProcedure,
  KnxMemoryLocation,
  KnxModuleDef,
  KnxParameterCalculationDef,
  KnxParameterDef,
  KnxParameterRefDef,
  KnxParameterType,
  KnxProdBaggageEntry,
  KnxProdParseOptions,
  KnxPropertyLocation,
  KnxWhenNode,
  ParsedKnxProd,
  KnxExtractedBaggage,
} from "./types";

interface XmlCallbacks {
  onStartElement: (tag: string, attrs: Record<string, string>, selfClosing: boolean) => void;
  onEndElement: (tag: string) => void;
  onText?: (text: string) => void;
  /** Optional guard returning true only when text content is currently needed (skips whitespace slicing). */
  shouldReadText?: () => boolean;
  /** Optional fast-skip predicate: return true to ignore an entire subtree's children until matching end tag. */
  shouldSkipSubtree?: (tag: string, attrs: Record<string, string>) => boolean;
}

const DETACH_SCRATCH = Buffer.alloc(8192);

function detachString(s: string): string {
  if (s.length <= 2700) {
    const bytes = DETACH_SCRATCH.write(s, 0, "utf8");
    return DETACH_SCRATCH.toString("utf8", 0, bytes);
  }
  const byteLen = Buffer.byteLength(s, "utf8");
  if (byteLen <= DETACH_SCRATCH.length) {
    DETACH_SCRATCH.write(s, 0, "utf8");
    return DETACH_SCRATCH.toString("utf8", 0, byteLen);
  }
  return Buffer.from(s, "utf8").toString("utf8");
}

function detachLdCtrlStep(tag: string, attrs: Record<string, string>): KnxLdCtrlStep {
  const safeTag = tag.length >= 13 ? detachString(tag) : tag;
  let hasLongKey = false;
  for (const k in attrs) {
    if (k.length >= 13) {
      hasLongKey = true;
      break;
    }
  }
  if (!hasLongKey) {
    return { tag: safeTag, attrs };
  }
  const safeAttrs: Record<string, string> = {};
  for (const k in attrs) {
    safeAttrs[k.length >= 13 ? detachString(k) : k] = attrs[k];
  }
  return { tag: safeTag, attrs: safeAttrs };
}

/**
 * Detaches V8 SlicedString slices >= 13 chars extracted from large (>4 KB) XML chunks/strings
 * so raw XML buffers can be reclaimed by GC instead of being pinned in heap.
 */
function detachSlice(s: string, start: number, end: number): string {
  const sub = s.slice(start, end);
  if (s.length > 4096 && sub.length >= 13) {
    return detachString(sub);
  }
  return sub;
}

export function decodeXmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (match, entity: string) => {
    switch (entity) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
          const cp = parseInt(entity.slice(2), 16);
          return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
        }
        if (entity.startsWith("#")) {
          const cp = parseInt(entity.slice(1), 10);
          return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
        }
        return match;
    }
  });
}

/**
 * Fast zero-regex attribute parser for XML start tags.
 */
function parseTagAttributes(tagBody: string, startIdx: number, endIdx: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  let i = startIdx;

  while (i < endIdx) {
    // Skip whitespace
    while (i < endIdx && tagBody.charCodeAt(i) <= 32) i++;
    if (i >= endIdx) break;

    const nameStart = i;
    while (i < endIdx) {
      const c = tagBody.charCodeAt(i);
      if (c === 61 /* = */ || c <= 32 || c === 47 /* / */) break;
      i++;
    }
    const name = tagBody.slice(nameStart, i);
    while (i < endIdx && tagBody.charCodeAt(i) <= 32) i++;
    if (i >= endIdx || tagBody.charCodeAt(i) !== 61 /* = */) {
      continue;
    }
    i++; // skip '='
    while (i < endIdx && tagBody.charCodeAt(i) <= 32) i++;
    if (i >= endIdx) break;

    const quote = tagBody.charCodeAt(i);
    if (quote === 34 /* " */ || quote === 39 /* ' */) {
      i++;
      const valStart = i;
      const valEnd = tagBody.indexOf(quote === 34 ? '"' : "'", valStart);
      if (valEnd === -1 || valEnd > endIdx) break;
      const rawVal = tagBody.slice(valStart, valEnd);
      if (rawVal.includes("&")) {
        const decoded = decodeXmlEntities(rawVal);
        attrs[name] =
          decoded === rawVal && tagBody.length > 4096 && rawVal.length >= 13 ? detachString(rawVal) : decoded;
      } else {
        attrs[name] = tagBody.length > 4096 && rawVal.length >= 13 ? detachString(rawVal) : rawVal;
      }
      i = valEnd + 1;
    } else {
      const valStart = i;
      while (i < endIdx && tagBody.charCodeAt(i) > 32) i++;
      attrs[name] = detachSlice(tagBody, valStart, i);
    }
  }

  return attrs;
}

/**
 * High-speed streaming XML scanner that processes arbitrarily large XML streams (64+ MB)
 * in chunks with optional subtree fast-skipping (e.g., skipping 30+ MB `<Languages>` sections).
 */
async function parseXmlStream(stream: Readable, callbacks: XmlCallbacks): Promise<void> {
  let leftover = "";
  let skipTag: string | null = null;
  let skipDepth = 0;

  const processBuffer = (data: string, isFinal: boolean): string => {
    let pos = 0;
    const len = data.length;

    while (pos < len) {
      // Fast-path when skipping an entire subtree (e.g. <Languages>...</Languages>)
      if (skipTag !== null) {
        const tagLen = skipTag.length;
        const hit = data.indexOf(skipTag, pos);
        if (hit === -1) {
          if (isFinal) return "";
          const keepFrom = Math.max(pos, len - (tagLen + 32));
          return data.slice(keepFrom);
        }
        const afterIdx = hit + tagLen;
        if (afterIdx >= len) {
          if (isFinal) return "";
          return data.slice(Math.max(pos, hit - 32));
        }
        const afterCh = data.charCodeAt(afterIdx);
        if (afterCh > 32 && afterCh !== 62 /* > */ && afterCh !== 47 /* / */) {
          pos = hit + 1;
          continue;
        }
        let tagStart = -1;
        let isClosing = false;
        if (hit >= 1 && data.charCodeAt(hit - 1) === 60 /* < */) {
          tagStart = hit - 1;
        } else if (hit >= 2 && data.charCodeAt(hit - 2) === 60 && data.charCodeAt(hit - 1) === 47 /* / */) {
          tagStart = hit - 2;
          isClosing = true;
        } else if (hit >= 2 && data.charCodeAt(hit - 1) === 58 /* : */) {
          let k = hit - 2;
          while (
            k >= pos &&
            data.charCodeAt(k) > 32 &&
            data.charCodeAt(k) !== 60 &&
            data.charCodeAt(k) !== 62 &&
            data.charCodeAt(k) !== 34 &&
            data.charCodeAt(k) !== 39
          ) {
            k--;
          }
          if (k >= pos && data.charCodeAt(k) === 60) {
            tagStart = k;
            isClosing = data.charCodeAt(k + 1) === 47;
          }
        }
        if (tagStart === -1) {
          pos = hit + 1;
          continue;
        }
        let gt = -1;
        let quoteChar = 0;
        for (let i = afterIdx; i < len; i++) {
          const ch = data.charCodeAt(i);
          if (quoteChar !== 0) {
            if (ch === quoteChar) quoteChar = 0;
          } else if (ch === 34 || ch === 39) {
            quoteChar = ch;
          } else if (ch === 62 /* > */) {
            gt = i;
            break;
          }
        }
        if (gt === -1) {
          if (isFinal) return "";
          return data.slice(tagStart);
        }
        if (isClosing) {
          skipDepth--;
          if (skipDepth === 0) {
            skipTag = null;
          }
        } else if (data.charCodeAt(gt - 1) !== 47 /* / */) {
          skipDepth++;
        }
        pos = gt + 1;
        continue;
      }

      const wantsText = callbacks.onText !== undefined && (!callbacks.shouldReadText || callbacks.shouldReadText());
      const lt = data.indexOf("<", pos);
      if (lt === -1) {
        if (wantsText && pos < len) {
          // Keep tail safely if it ends with an incomplete entity like "&lt"
          const amp = data.lastIndexOf("&");
          if (!isFinal && amp >= pos && amp >= len - 12 && data.indexOf(";", amp) === -1) {
            if (amp > pos) {
              const raw = data.slice(pos, amp);
              const decoded = raw.includes("&") ? decodeXmlEntities(raw) : raw;
              callbacks.onText!(decoded === raw && len > 4096 && raw.length >= 13 ? detachString(raw) : decoded);
            }
            return data.slice(amp);
          }
          const raw = data.slice(pos);
          const decoded = raw.includes("&") ? decodeXmlEntities(raw) : raw;
          callbacks.onText!(decoded === raw && len > 4096 && raw.length >= 13 ? detachString(raw) : decoded);
        }
        return "";
      }

      if (lt > pos && wantsText) {
        const raw = data.slice(pos, lt);
        const decoded = raw.includes("&") ? decodeXmlEntities(raw) : raw;
        callbacks.onText!(decoded === raw && len > 4096 && raw.length >= 13 ? detachString(raw) : decoded);
      }

      // Need at least 2 chars to identify tag type
      if (lt + 1 >= len) {
        return data.slice(lt);
      }

      const c1 = data.charCodeAt(lt + 1);

      // Comment or CDATA or DOCTYPE: <!
      if (c1 === 33 /* ! */) {
        if (data.startsWith("<!--", lt)) {
          const endComment = data.indexOf("-->", lt + 4);
          if (endComment === -1) return data.slice(lt);
          pos = endComment + 3;
          continue;
        }
        if (data.startsWith("<![CDATA[", lt)) {
          const endCdata = data.indexOf("]]>", lt + 9);
          if (endCdata === -1) return data.slice(lt);
          if (wantsText) {
            callbacks.onText!(detachSlice(data, lt + 9, endCdata));
          }
          pos = endCdata + 3;
          continue;
        }
        if (!isFinal && lt + 9 > len) {
          return data.slice(lt);
        }
        const gt = data.indexOf(">", lt + 2);
        if (gt === -1) return data.slice(lt);
        pos = gt + 1;
        continue;
      }

      // Processing instruction: <? ... ?>
      if (c1 === 63 /* ? */) {
        const endPi = data.indexOf("?>", lt + 2);
        if (endPi === -1) return data.slice(lt);
        pos = endPi + 2;
        continue;
      }

      // Find end of tag '>' (respecting quoted attributes containing '>')
      let gt = -1;
      let quoteChar = 0;
      for (let i = lt + 1; i < len; i++) {
        const ch = data.charCodeAt(i);
        if (quoteChar !== 0) {
          if (ch === quoteChar) quoteChar = 0;
        } else {
          if (ch === 34 /* " */ || ch === 39 /* ' */) {
            quoteChar = ch;
          } else if (ch === 62 /* > */) {
            gt = i;
            break;
          }
        }
      }
      if (gt === -1) {
        return data.slice(lt);
      }

      // Closing tag: </Name>
      if (c1 === 47 /* / */) {
        let nameEnd = lt + 2;
        let tagStartIdx = nameEnd;
        while (nameEnd < gt) {
          const ch = data.charCodeAt(nameEnd);
          if (ch <= 32) break;
          if (ch === 58 /* : */ && tagStartIdx === lt + 2) tagStartIdx = nameEnd + 1;
          nameEnd++;
        }
        const tagName = data.slice(tagStartIdx, nameEnd);
        callbacks.onEndElement(tagName);
        pos = gt + 1;
        continue;
      }

      // Start tag: <Name attr="val" ... /> or <Name ...>
      let nameEnd = lt + 1;
      let tagStartIdx = nameEnd;
      while (nameEnd < gt) {
        const ch = data.charCodeAt(nameEnd);
        if (ch <= 32 || ch === 47 /* / */) break;
        if (ch === 58 /* : */ && tagStartIdx === lt + 1) tagStartIdx = nameEnd + 1;
        nameEnd++;
      }
      const tagName = data.slice(tagStartIdx, nameEnd);
      const selfClosing = data.charCodeAt(gt - 1) === 47; /* / */
      const attrEnd = selfClosing ? gt - 1 : gt;
      const attrs = nameEnd < attrEnd ? parseTagAttributes(data, nameEnd, attrEnd) : {};

      if (!selfClosing && callbacks.shouldSkipSubtree && callbacks.shouldSkipSubtree(tagName, attrs)) {
        skipTag = len > 4096 && tagName.length >= 13 ? detachString(tagName) : tagName;
        skipDepth = 1;
        pos = gt + 1;
        continue;
      }

      callbacks.onStartElement(tagName, attrs, selfClosing);
      if (selfClosing) {
        callbacks.onEndElement(tagName);
      }

      pos = gt + 1;
    }

    return "";
  };

  const decoder = new StringDecoder("utf8");
  let firstChunk = true;
  for await (const rawChunk of stream) {
    let text = typeof rawChunk === "string" ? rawChunk : decoder.write(rawChunk as Buffer);
    if (!text) continue;
    if (firstChunk) {
      firstChunk = false;
      if (text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1);
      }
    }
    leftover = processBuffer(leftover + text, false);
  }
  const rem = decoder.end();
  if (rem) {
    leftover += rem;
  }
  if (leftover.length > 0) {
    processBuffer(leftover, true);
  }
}

function parseXmlStringSync(xml: string, callbacks: XmlCallbacks): void {
  const clean = xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml;
  let pos = 0;
  const len = clean.length;
  let skipTag: string | null = null;
  let skipDepth = 0;

  while (pos < len) {
    if (skipTag !== null) {
      const tagLen = skipTag.length;
      const hit = clean.indexOf(skipTag, pos);
      if (hit === -1) break;
      const afterIdx = hit + tagLen;
      if (afterIdx >= len) break;
      const afterCh = clean.charCodeAt(afterIdx);
      if (afterCh > 32 && afterCh !== 62 /* > */ && afterCh !== 47 /* / */) {
        pos = hit + 1;
        continue;
      }
      let tagStart = -1;
      let isClosing = false;
      if (hit >= 1 && clean.charCodeAt(hit - 1) === 60 /* < */) {
        tagStart = hit - 1;
      } else if (hit >= 2 && clean.charCodeAt(hit - 2) === 60 && clean.charCodeAt(hit - 1) === 47 /* / */) {
        tagStart = hit - 2;
        isClosing = true;
      } else if (hit >= 2 && clean.charCodeAt(hit - 1) === 58 /* : */) {
        let k = hit - 2;
        while (
          k >= pos &&
          clean.charCodeAt(k) > 32 &&
          clean.charCodeAt(k) !== 60 &&
          clean.charCodeAt(k) !== 62 &&
          clean.charCodeAt(k) !== 34 &&
          clean.charCodeAt(k) !== 39
        ) {
          k--;
        }
        if (k >= pos && clean.charCodeAt(k) === 60) {
          tagStart = k;
          isClosing = clean.charCodeAt(k + 1) === 47;
        }
      }
      if (tagStart === -1) {
        pos = hit + 1;
        continue;
      }
      let gt = -1;
      let quoteChar = 0;
      for (let i = afterIdx; i < len; i++) {
        const ch = clean.charCodeAt(i);
        if (quoteChar !== 0) {
          if (ch === quoteChar) quoteChar = 0;
        } else if (ch === 34 || ch === 39) {
          quoteChar = ch;
        } else if (ch === 62 /* > */) {
          gt = i;
          break;
        }
      }
      if (gt === -1) break;
      if (isClosing) {
        skipDepth--;
        if (skipDepth === 0) skipTag = null;
      } else if (clean.charCodeAt(gt - 1) !== 47) {
        skipDepth++;
      }
      pos = gt + 1;
      continue;
    }

    const wantsText = callbacks.onText !== undefined && (!callbacks.shouldReadText || callbacks.shouldReadText());
    const lt = clean.indexOf("<", pos);
    if (lt === -1) {
      if (wantsText && pos < len) {
        const raw = clean.slice(pos);
        const decoded = raw.includes("&") ? decodeXmlEntities(raw) : raw;
        callbacks.onText!(decoded === raw && len > 4096 && raw.length >= 13 ? detachString(raw) : decoded);
      }
      break;
    }
    if (lt > pos && wantsText) {
      const raw = clean.slice(pos, lt);
      const decoded = raw.includes("&") ? decodeXmlEntities(raw) : raw;
      callbacks.onText!(decoded === raw && len > 4096 && raw.length >= 13 ? detachString(raw) : decoded);
    }
    const c1 = clean.charCodeAt(lt + 1);
    if (c1 === 33) {
      if (clean.startsWith("<!--", lt)) {
        const end = clean.indexOf("-->", lt + 4);
        pos = end === -1 ? len : end + 3;
        continue;
      }
      if (clean.startsWith("<![CDATA[", lt)) {
        const end = clean.indexOf("]]>", lt + 9);
        if (end !== -1 && wantsText) callbacks.onText!(detachSlice(clean, lt + 9, end));
        pos = end === -1 ? len : end + 3;
        continue;
      }
      const gt = clean.indexOf(">", lt + 2);
      pos = gt === -1 ? len : gt + 1;
      continue;
    }
    if (c1 === 63) {
      const end = clean.indexOf("?>", lt + 2);
      pos = end === -1 ? len : end + 2;
      continue;
    }

    let gt = -1;
    let quoteChar = 0;
    for (let i = lt + 1; i < len; i++) {
      const ch = clean.charCodeAt(i);
      if (quoteChar !== 0) {
        if (ch === quoteChar) quoteChar = 0;
      } else if (ch === 34 || ch === 39) {
        quoteChar = ch;
      } else if (ch === 62) {
        gt = i;
        break;
      }
    }
    if (gt === -1) break;

    if (c1 === 47) {
      let nameEnd = lt + 2;
      let tagStartIdx = nameEnd;
      while (nameEnd < gt) {
        const ch = clean.charCodeAt(nameEnd);
        if (ch <= 32) break;
        if (ch === 58 /* : */ && tagStartIdx === lt + 2) tagStartIdx = nameEnd + 1;
        nameEnd++;
      }
      callbacks.onEndElement(clean.slice(tagStartIdx, nameEnd));
      pos = gt + 1;
      continue;
    }

    let nameEnd = lt + 1;
    let tagStartIdx = nameEnd;
    while (nameEnd < gt) {
      const ch = clean.charCodeAt(nameEnd);
      if (ch <= 32 || ch === 47) break;
      if (ch === 58 /* : */ && tagStartIdx === lt + 1) tagStartIdx = nameEnd + 1;
      nameEnd++;
    }
    const tagName = clean.slice(tagStartIdx, nameEnd);
    const selfClosing = clean.charCodeAt(gt - 1) === 47;
    const attrEnd = selfClosing ? gt - 1 : gt;
    const attrs = nameEnd < attrEnd ? parseTagAttributes(clean, nameEnd, attrEnd) : {};

    if (!selfClosing && callbacks.shouldSkipSubtree && callbacks.shouldSkipSubtree(tagName, attrs)) {
      skipTag = len > 4096 && tagName.length >= 13 ? detachString(tagName) : tagName;
      skipDepth = 1;
      pos = gt + 1;
      continue;
    }

    callbacks.onStartElement(tagName, attrs, selfClosing);
    if (selfClosing) callbacks.onEndElement(tagName);
    pos = gt + 1;
  }
}

function parseIntOpt(val?: string): number | undefined {
  if (val === undefined || val === "") return undefined;
  const n = parseInt(val, 10);
  return Number.isNaN(n) ? undefined : n;
}

function parseFloatOpt(val?: string): number | undefined {
  if (val === undefined || val === "") return undefined;
  const n = parseFloat(val);
  return Number.isNaN(n) ? undefined : n;
}

function parseBool(val: string | undefined, defaultVal: boolean): boolean {
  if (val === undefined) return defaultVal;
  return val === "true" || val === "1";
}

function parseManufacturerId(refId: string): number {
  const m = /M-([0-9A-Fa-f]{4})/.exec(refId);
  return m ? parseInt(m[1], 16) : 0;
}

function parseMaskVersionNumber(maskVersionId: string): number {
  const m = /MV-([0-9A-Fa-f]{4})/.exec(maskVersionId);
  return m ? parseInt(m[1], 16) : 0;
}

/**
 * Resolves the KNX Management Model (`SystemB`, `BimM112`, `Bcu2`, `Bcu1`, `PropertyBased`, `None`)
 * from an optional `knx_master.xml` `<MaskVersion>` definition or from the 16-bit MaskVersion (`DD0`).
 */
export function resolveManagementModel(
  maskVersion: number,
  maskVersionDef?: Pick<KnxMaskVersion, "managementModel">,
): KnxManagementModel {
  const raw = maskVersionDef?.managementModel;
  if (
    raw === "SystemB" ||
    raw === "BimM112" ||
    raw === "Bcu2" ||
    raw === "Bcu1" ||
    raw === "PropertyBased" ||
    raw === "None"
  ) {
    return raw;
  }

  const mv = maskVersion & 0xffff;
  // System B (TP1 / PL110 / RF / Coupler 2920 / IP)
  if (mv === 0x07b0 || mv === 0x17b0 || mv === 0x27b0 || mv === 0x2920 || mv === 0x57b0) {
    return "SystemB";
  }
  // System 7 / BIM M112 (TP1 / PL / RF / IP)
  if (mv === 0x0700 || mv === 0x0701 || mv === 0x0705 || mv === 0x1900 || mv === 0x2705 || mv === 0x5705) {
    return "BimM112";
  }
  // System 2 / BCU2
  if (mv === 0x0020 || mv === 0x0021 || mv === 0x0025) {
    return "Bcu2";
  }
  // System 300 (PropertyBased)
  if (mv === 0x0300) {
    return "PropertyBased";
  }
  // Dummy / cEMI Server
  if (mv === 0x0001 || mv === 0x0310 || mv === 0x1310) {
    return "None";
  }
  // System 1 / BCU1 & BCU1 Couplers
  if (
    (mv >= 0x0010 && mv <= 0x0013) ||
    (mv >= 0x1011 && mv <= 0x1013) ||
    mv === 0x0900 ||
    mv === 0x0910 ||
    mv === 0x0911 ||
    mv === 0x0912 ||
    mv === 0x091a
  ) {
    return "Bcu1";
  }

  // Fallback by low-byte mask family convention (0x?7B0 -> SystemB, 0x?70? -> BimM112)
  if ((mv & 0x0fff) === 0x07b0) return "SystemB";
  if ((mv & 0x0ff0) === 0x0700) return "BimM112";
  if ((mv & 0x0ff0) === 0x0020) return "Bcu2";
  if ((mv & 0x0ff0) === 0x0010 || (mv & 0x0f00) === 0x0900) return "Bcu1";
  return "SystemB";
}

/**
 * Returns true if the given 16-bit MaskVersion represents a KNX Line/Area/Media Coupler or IP Router.
 */
export function isCouplerMaskVersion(maskVersion: number): boolean {
  const mv = maskVersion & 0xffff;
  return mv === 0x0900 || mv === 0x0910 || mv === 0x0911 || mv === 0x0912 || mv === 0x091a || mv === 0x2920;
}

/**
 * Returns true for pure legacy BCU1 masks (`MV-0010`..`MV-0013`, `MV-1011`..`MV-1013`, `MV-0900`, `MV-0910`, `MV-0911`)
 * that do not implement KNX Interface Objects (`A_PropertyValue_Read`).
 * Note: `MV-091A` and `MV-0912` couplers DO expose Interface Objects (`Obj 0` & `ObjType 6`).
 */
export function isPureBcu1MemoryOnlyMask(maskVersion: number): boolean {
  const mv = maskVersion & 0xffff;
  return (
    (mv >= 0x0010 && mv <= 0x0013) || (mv >= 0x1011 && mv <= 0x1013) || mv === 0x0900 || mv === 0x0910 || mv === 0x0911
  );
}

function parseFlag(val: string | undefined, fallback: FlagSetting): FlagSetting {
  if (val === "Enabled" || val === "Disabled") return val;
  return fallback;
}

function parsePriority(val: string | undefined): GroupObjectPriority {
  if (val === "System" || val === "Normal" || val === "Urgent" || val === "Alert" || val === "Low") {
    return val;
  }
  return "Low";
}

/**
 * Parses `knx_master.xml` to extract `<MaskVersion>` definitions and their non-legacy `<HawkConfigurationData>`
 * (including System B `MV-07B0` `<Procedure>` templates and `<Resources>`).
 */
export function parseKnxMasterMaskVersions(masterXml: string): Map<string, KnxMaskVersion> {
  const maskVersions = new Map<string, KnxMaskVersion>();

  let currentMv: KnxMaskVersion | null = null;
  let inHawk = false;
  let ignoreLegacyHawk = false;
  let currentResource: KnxMaskResource | null = null;
  let currentProcedure: KnxMasterProcedure | null = null;

  parseXmlStringSync(masterXml, {
    shouldSkipSubtree(tag, attrs) {
      if (
        tag === "Languages" ||
        tag === "DatapointTypes" ||
        tag === "Manufacturers" ||
        tag === "FunctionTypes" ||
        tag === "SpaceUsages"
      ) {
        return true;
      }
      if (tag === "HawkConfigurationData" && attrs.LegacyVersion !== undefined) {
        return true;
      }
      return false;
    },
    onStartElement(tag, attrs) {
      if (tag === "MaskVersion") {
        currentMv = {
          id: attrs.Id ?? "",
          maskVersion: parseIntOpt(attrs.MaskVersion) ?? parseMaskVersionNumber(attrs.Id ?? ""),
          name: attrs.Name ?? "",
          managementModel: attrs.ManagementModel ?? "",
          mediumTypeRefId: attrs.MediumTypeRefId ?? "MT-0",
          downwardCompatibleMasks: [],
          features: {},
          resources: new Map(),
          procedures: [],
        };
        if (currentMv.id) {
          maskVersions.set(currentMv.id, currentMv);
        }
        return;
      }
      if (!currentMv) return;

      if (tag === "DownwardCompatibleMask" && attrs.RefId) {
        if (!currentMv.downwardCompatibleMasks.includes(attrs.RefId)) {
          currentMv.downwardCompatibleMasks.push(attrs.RefId);
        }
        return;
      }

      if (tag === "HawkConfigurationData") {
        ignoreLegacyHawk = attrs.LegacyVersion !== undefined;
        inHawk = !ignoreLegacyHawk;
        return;
      }
      if (!inHawk) return;

      if (tag === "Feature" && attrs.Name) {
        currentMv.features[attrs.Name] = attrs.Value ?? "";
      } else if (tag === "Resource" && attrs.Name) {
        currentResource = {
          name: attrs.Name,
          access: attrs.Access ?? "",
          addressSpace: "",
        };
        currentMv.resources.set(currentResource.name, currentResource);
      } else if (tag === "Location" && currentResource) {
        currentResource.addressSpace = attrs.AddressSpace ?? "";
        currentResource.interfaceObjectRef = parseIntOpt(attrs.InterfaceObjectRef);
        currentResource.propertyId = parseIntOpt(attrs.PropertyID);
        currentResource.startAddress = parseIntOpt(attrs.StartAddress);
      } else if (tag === "ResourceType" && currentResource) {
        currentResource.length = parseIntOpt(attrs.Length);
        currentResource.flavour = attrs.Flavour;
      } else if (tag === "Procedure") {
        currentProcedure = {
          procedureType: attrs.ProcedureType ?? "",
          procedureSubType: attrs.ProcedureSubType ?? "",
          access: attrs.Access ?? "",
          steps: [],
        };
        currentMv.procedures.push(currentProcedure);
      } else if (currentProcedure && tag.startsWith("LdCtrl")) {
        currentProcedure.steps.push(detachLdCtrlStep(tag, attrs));
      }
    },
    onEndElement(tag) {
      if (tag === "MaskVersion") {
        currentMv = null;
        inHawk = false;
      } else if (tag === "HawkConfigurationData") {
        inHawk = false;
        ignoreLegacyHawk = false;
      } else if (tag === "Resource") {
        currentResource = null;
      } else if (tag === "Procedure") {
        currentProcedure = null;
      }
    },
  });

  return maskVersions;
}

/**
 * Infers a standard MIME type from a baggage or user filename (zero external dependencies).
 */
export function guessMimeTypeFromFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".webp":
      return "image/webp";
    case ".bmp":
      return "image/bmp";
    case ".ico":
      return "image/x-icon";
    case ".pdf":
      return "application/pdf";
    case ".zip":
      return "application/zip";
    case ".xml":
      return "application/xml";
    case ".json":
      return "application/json";
    case ".txt":
    case ".csv":
      return ext === ".csv" ? "text/csv" : "text/plain";
    case ".html":
    case ".htm":
      return "text/html";
    default:
      return "application/octet-stream";
  }
}

const IMAGE_MIME_PREFIX = "image/";

/**
 * Builds a lazy, cached icon reader that resolves `<Enumeration Icon="..." />` names from:
 * 1. An application's `IconFile` ZIP baggage (e.g. `M-0071_BG-...-icons.2Ezip`), indexed once per ZIP.
 * 2. Loose image files in manufacturer `Baggages` matching the icon name or filename stem.
 */
export function createKnxProdIconReader(
  baggages: KnxProdBaggageEntry[] | undefined,
  readBaggage: ((refIdOrName: string) => KnxExtractedBaggage | undefined) | undefined,
): (iconName: string, iconFileRefId?: string) => KnxExtractedBaggage | undefined {
  const zipIndexCache = new Map<
    string,
    {
      baggage: KnxExtractedBaggage;
      zip: ZipReader;
      entryByKey: Map<string, string>;
    } | null
  >();

  const loadIconZip = (iconFileRefId: string) => {
    if (zipIndexCache.has(iconFileRefId)) {
      return zipIndexCache.get(iconFileRefId) ?? null;
    }
    if (!readBaggage) {
      zipIndexCache.set(iconFileRefId, null);
      return null;
    }
    const bag = readBaggage(iconFileRefId);
    if (!bag || bag.buffer.length < 4) {
      zipIndexCache.set(iconFileRefId, null);
      return null;
    }
    try {
      const zip = ZipReader.fromBuffer(bag.buffer);
      const entryByKey = new Map<string, string>();
      for (const entry of zip.listEntries()) {
        if (entry.isDirectory) continue;
        const base = path.posix.basename(entry.fileName);
        if (!base) continue;
        const baseLower = base.toLowerCase();
        const stemLower = baseLower.replace(/\.[^.]+$/, "");
        const isImg = guessMimeTypeFromFilename(base).startsWith(IMAGE_MIME_PREFIX);
        if (!entryByKey.has(baseLower) || isImg) {
          entryByKey.set(baseLower, entry.fileName);
        }
        if (stemLower && (!entryByKey.has(stemLower) || isImg)) {
          entryByKey.set(stemLower, entry.fileName);
        }
      }
      const loaded = { baggage: bag, zip, entryByKey };
      zipIndexCache.set(iconFileRefId, loaded);
      return loaded;
    } catch {
      zipIndexCache.set(iconFileRefId, null);
      return null;
    }
  };

  return (iconName: string, iconFileRefId?: string): KnxExtractedBaggage | undefined => {
    const q = iconName.trim();
    if (!q || !readBaggage) return undefined;
    const qLower = q.toLowerCase();
    const qStem = qLower.replace(/\.[^.]+$/, "");

    // 1. Look inside the application's IconFile ZIP archive first (standard ETS convention)
    if (iconFileRefId) {
      const archive = loadIconZip(iconFileRefId);
      if (archive) {
        const hitName = archive.entryByKey.get(qLower) ?? archive.entryByKey.get(qStem);
        if (hitName) {
          try {
            const buf = archive.zip.readEntryBuffer(hitName);
            const fname = path.posix.basename(hitName);
            return {
              id: q,
              manufacturerId: archive.baggage.manufacturerId,
              targetPath: archive.baggage.targetPath,
              name: fname,
              filename: fname,
              zipEntryPath: `${archive.baggage.zipEntryPath}!/${hitName}`,
              mimeType: guessMimeTypeFromFilename(fname),
              size: buf.length,
              buffer: buf,
            };
          } catch {
            // Fall through to loose baggages
          }
        }
      }
    }

    // 2. Fallback: look for a loose image baggage matching exact filename or stem
    if (baggages && baggages.length > 0) {
      const matched = baggages.find((b) => {
        if (!b.mimeType.startsWith(IMAGE_MIME_PREFIX)) return false;
        const nameLower = b.name.toLowerCase();
        return nameLower === qLower || nameLower.replace(/\.[^.]+$/, "") === qStem;
      });
      if (matched) {
        return readBaggage(matched.id);
      }
    }

    // 3. Final fallback for custom readBaggage implementations without baggages metadata
    const direct = readBaggage(q) ?? readBaggage(`${q}.png`) ?? readBaggage(`${q}.svg`);
    return direct && direct.mimeType.startsWith(IMAGE_MIME_PREFIX) ? direct : undefined;
  };
}

/**
 * Parses `M-xxxx/Baggages.xml` into indexed `KnxProdBaggageEntry` metadata.
 */
export function parseKnxProdBaggagesXml(baggagesXml: string, manufacturerId: string): KnxProdBaggageEntry[] {
  const result: KnxProdBaggageEntry[] = [];
  parseXmlStringSync(baggagesXml, {
    onStartElement(tag, attrs) {
      if (tag === "Baggage" && attrs.Id && attrs.Name) {
        const targetPath = (attrs.TargetPath ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
        const name = attrs.Name;
        const rel = targetPath ? `${targetPath}/${name}` : name;
        const zipEntryPath = `${manufacturerId}/Baggages/${rel}`;
        result.push({
          id: attrs.Id,
          manufacturerId,
          targetPath,
          name,
          zipEntryPath,
          mimeType: guessMimeTypeFromFilename(name),
        });
      }
    },
    onEndElement() {},
  });
  return result;
}

/**
 * Parses `M-xxxx/Hardware.xml`.
 */
export function parseHardwareXml(hardwareXml: string): KnxHardwareInfo[] {
  const result: KnxHardwareInfo[] = [];
  let currentHw: KnxHardwareInfo | null = null;

  parseXmlStringSync(hardwareXml, {
    shouldSkipSubtree(tag) {
      return tag === "Languages";
    },
    onStartElement(tag, attrs) {
      if (tag === "Hardware" && attrs.Id) {
        currentHw = {
          id: attrs.Id,
          name: attrs.Name ?? "",
          serialNumber: attrs.SerialNumber,
          versionNumber: parseIntOpt(attrs.VersionNumber),
          busCurrent: parseIntOpt(attrs.BusCurrent),
          hasIndividualAddress: parseBool(attrs.HasIndividualAddress, true),
          hasApplicationProgram: parseBool(attrs.HasApplicationProgram, true),
          products: [],
          applicationProgramRefIds: [],
        };
        result.push(currentHw);
      } else if (tag === "Product" && currentHw && attrs.Id) {
        const prod: KnxHardwareProduct = {
          id: attrs.Id,
          text: attrs.Text ?? "",
          orderNumber: attrs.OrderNumber ?? "",
          isRailMounted: attrs.IsRailMounted !== undefined ? parseBool(attrs.IsRailMounted, false) : undefined,
          defaultLanguage: attrs.DefaultLanguage,
        };
        currentHw.products.push(prod);
      } else if (tag === "ApplicationProgramRef" && currentHw && attrs.RefId) {
        currentHw.applicationProgramRefIds.push(attrs.RefId);
      }
    },
    onEndElement(tag) {
      if (tag === "Hardware" && currentHw) {
        // Note: outer <Hardware> wrapper has no Id, inner <Hardware Id="..."> sets currentHw
        // Only clear when matching the inner Hardware element
      }
    },
  });

  return result;
}

/**
 * Streams and parses a KNX ApplicationProgram XML (`M-xxxx/M-xxxx_A-*.xml`).
 */
export async function parseApplicationProgramStream(
  stream: Readable,
  options: KnxProdParseOptions = {},
): Promise<KnxApplicationProgram[]> {
  const apps: KnxApplicationProgram[] = [];
  const wantedLanguage = options.language;

  let manufacturerRefId = "";
  let app: KnxApplicationProgram | null = null;
  let currentModuleDef: KnxModuleDef | null = null;

  // Helpers that target either the active ModuleDef or the root ApplicationProgram
  const targetParams = () => (currentModuleDef ? currentModuleDef.parameters : app!.parameters);
  const targetParamRefs = () => (currentModuleDef ? currentModuleDef.parameterRefs : app!.parameterRefs);
  const targetComObjects = () => (currentModuleDef ? currentModuleDef.comObjects : app!.comObjects);
  const targetComObjectRefs = () => (currentModuleDef ? currentModuleDef.comObjectRefs : app!.comObjectRefs);
  const targetCalcs = () => (currentModuleDef ? currentModuleDef.parameterCalculations : app!.parameterCalculations);

  // Active parsing contexts
  let currentSegment: {
    kind: "RelativeSegment" | "AbsoluteSegment";
    attrs: Record<string, string>;
    dataChunks: string[];
    maskChunks: string[];
  } | null = null;
  let currentSegmentChild: "Data" | "Mask" | null = null;

  let currentParamType: KnxParameterType | null = null;
  let currentRestrictionEnums: KnxEnumerationValue[] | null = null;

  let unionCounter = 0;
  let currentUnion: {
    id: string;
    sizeInBit: number;
    memory?: KnxMemoryLocation;
    params: KnxParameterDef[];
  } | null = null;
  let currentParam: KnxParameterDef | null = null;

  let currentCalc: KnxParameterCalculationDef | null = null;
  let currentCalcSection: "LR" | "RL" | "LParams" | "RParams" | null = null;
  let calcTextChunks: string[] = [];

  let currentLoadProc: KnxAppLoadProcedure | null = null;
  let inExtension = false;
  let inScript = false;
  let scriptChunks: string[] = [];

  // Dynamic AST builder stack
  let inDynamic = false;
  type DynStackFrame =
    | { kind: "Root"; tag: "Dynamic"; children: KnxDynamicNode[] }
    | { kind: "Container"; tag: string; node: Extract<KnxDynamicNode, { type: "Container" }> }
    | { kind: "Choose"; tag: "choose"; node: Extract<KnxDynamicNode, { type: "Choose" }> }
    | { kind: "When"; tag: "when"; node: KnxWhenNode }
    | { kind: "Repeat"; tag: "Repeat"; node: Extract<KnxDynamicNode, { type: "Repeat" }> }
    | { kind: "Module"; tag: "Module"; node: Extract<KnxDynamicNode, { type: "Module" }> };
  const dynStack: DynStackFrame[] = [];

  const pushDynChild = (node: KnxDynamicNode) => {
    const top = dynStack[dynStack.length - 1];
    if (!top) return;
    if (top.kind === "Root") top.children.push(node);
    else if (top.kind === "Container") top.node.children.push(node);
    else if (top.kind === "When") top.node.children.push(node);
    else if (top.kind === "Repeat") top.node.children.push(node);
  };

  // Optional translation & language discovery
  let currentTranslationRefId: string | null = null;
  const translationsMap: Map<string, Record<string, string>> | null = wantedLanguage ? new Map() : null;
  const foundLanguages: string[] = [];
  const recordLanguage = (langId?: string) => {
    if (langId && !foundLanguages.includes(langId)) {
      foundLanguages.push(langId);
    }
  };

  await parseXmlStream(stream, {
    shouldSkipSubtree(tag, attrs) {
      if (tag === "Language") {
        recordLanguage(attrs.Identifier);
        return !wantedLanguage || attrs.Identifier !== wantedLanguage;
      }
      if (tag === "ApplicationProgram" && options.applicationId && attrs.Id !== options.applicationId) {
        return true;
      }
      // Skip purely binary/help metadata not needed for parameterization or programming
      if (tag === "Button" || tag === "HelpContext" || tag === "Baggages") {
        return true;
      }
      return false;
    },
    onStartElement(tag, attrs, selfClosing) {
      if (tag === "Manufacturer" && attrs.RefId) {
        manufacturerRefId = attrs.RefId;
        return;
      }
      if (tag === "Language" && attrs.Identifier) {
        recordLanguage(attrs.Identifier);
        return;
      }

      // Translations (only reached if wantedLanguage matches)
      if (translationsMap && tag === "TranslationElement" && attrs.RefId) {
        currentTranslationRefId = attrs.RefId;
        return;
      }
      if (translationsMap && tag === "Translation" && currentTranslationRefId && attrs.AttributeName) {
        let entry = translationsMap.get(currentTranslationRefId);
        if (!entry) {
          entry = {};
          translationsMap.set(currentTranslationRefId, entry);
        }
        entry[attrs.AttributeName] = attrs.Text ?? "";
        return;
      }

      if (tag === "ApplicationProgram" && attrs.Id) {
        const mfrId = parseManufacturerId(manufacturerRefId || attrs.Id);
        const maskVersionId = attrs.MaskVersion ?? "MV-07B0";
        const downloadInfoIncomplete = parseBool(attrs.DownloadInfoIncomplete, false);
        const defaultOptions: KnxApplicationOptions = {
          parameterByteOrder: "BigEndian",
          textParameterEncoding: "us-ascii",
          textParameterZeroTerminate: false,
          preferPartialDownloadIfApplicationLoaded: false,
          supportsExtendedMemoryServices: false,
          supportsExtendedPropertyServices: false,
        };
        const initialExt: KnxApplicationExtensionInfo = {
          requiresExternalSoftware: false,
          downloadInfoIncomplete,
          baggageRefIds: [],
          pluginParameterTypeIds: [],
          hasDownloadPlugin: downloadInfoIncomplete,
          hasUiPlugin: false,
          requiresDca: downloadInfoIncomplete,
        };
        app = {
          id: attrs.Id,
          manufacturerRefId: manufacturerRefId || `M-${mfrId.toString(16).toUpperCase().padStart(4, "0")}`,
          manufacturerId: mfrId,
          applicationNumber: parseIntOpt(attrs.ApplicationNumber) ?? 0,
          applicationVersion: parseIntOpt(attrs.ApplicationVersion) ?? 0,
          programType: attrs.ProgramType ?? "ApplicationProgram",
          maskVersionId,
          maskVersion: parseMaskVersionNumber(maskVersionId),
          name: attrs.Name ?? attrs.Id,
          visibleDescription: attrs.VisibleDescription,
          ...(attrs.IconFile ? { iconFile: attrs.IconFile } : {}),
          loadProcedureStyle: attrs.LoadProcedureStyle ?? "MergedProcedure",
          peiType: parseIntOpt(attrs.PeiType) ?? 0,
          defaultLanguage: attrs.DefaultLanguage ?? "en-US",
          dynamicTableManagement: parseBool(attrs.DynamicTableManagement, false),
          linkable: parseBool(attrs.Linkable, false),
          isSecureEnabled: parseBool(attrs.IsSecureEnabled, false),
          maxSecurityIndividualAddressEntries: parseIntOpt(attrs.MaxSecurityIndividualAddressEntries),
          maxSecurityGroupKeyTableEntries: parseIntOpt(attrs.MaxSecurityGroupKeyTableEntries),
          maxSecurityP2PKeyTableEntries: parseIntOpt(attrs.MaxSecurityP2PKeyTableEntries),
          addressTableMaxEntries: 255,
          associationTableMaxEntries: 255,
          extension: initialExt,
          options: defaultOptions,
          codeSegments: new Map(),
          parameterTypes: new Map(),
          parameters: new Map(),
          parameterRefs: new Map(),
          comObjects: new Map(),
          comObjectRefs: new Map(),
          parameterCalculations: [],
          allocators: new Map(),
          moduleDefs: new Map(),
          loadProcedures: [],
          dynamic: [],
          availableLanguages: [],
        };
        apps.push(app);
        return;
      }

      if (!app) return;

      // ---- Dynamic section ----
      if (tag === "Dynamic") {
        inDynamic = true;
        dynStack.length = 0;
        const targetRoot = currentModuleDef ? currentModuleDef.dynamic : app.dynamic;
        dynStack.push({ kind: "Root", tag: "Dynamic", children: targetRoot });
        return;
      }

      if (inDynamic) {
        if (tag === "choose") {
          const node: Extract<KnxDynamicNode, { type: "Choose" }> = {
            type: "Choose",
            paramRefId: attrs.ParamRefId ?? "",
            whens: [],
          };
          pushDynChild(node);
          dynStack.push({ kind: "Choose", tag: "choose", node });
        } else if (tag === "when") {
          const top = dynStack[dynStack.length - 1];
          const whenNode: KnxWhenNode = {
            test: attrs.test,
            isDefault: parseBool(attrs.default, false),
            children: [],
          };
          if (top && top.kind === "Choose") {
            top.node.whens.push(whenNode);
          }
          dynStack.push({ kind: "When", tag: "when", node: whenNode });
        } else if (tag === "ParameterRefRef" && attrs.RefId) {
          pushDynChild({
            type: "ParameterRefRef",
            refId: attrs.RefId,
            indentLevel: parseIntOpt(attrs.IndentLevel),
            ...(attrs.Cell ? { cell: attrs.Cell } : {}),
          });
        } else if (tag === "ComObjectRefRef" && attrs.RefId) {
          pushDynChild({
            type: "ComObjectRefRef",
            refId: attrs.RefId,
          });
        } else if (tag === "Assign" && attrs.TargetParamRefRef) {
          pushDynChild({
            type: "Assign",
            targetParamRefRef: attrs.TargetParamRefRef,
            sourceParamRefRef: attrs.SourceParamRefRef,
            value: attrs.Value,
          });
        } else if (tag === "Module" && attrs.RefId) {
          const modNode: Extract<KnxDynamicNode, { type: "Module" }> = {
            type: "Module",
            id: attrs.Id ?? "",
            refId: attrs.RefId,
            numericArgs: [],
          };
          pushDynChild(modNode);
          dynStack.push({ kind: "Module", tag: "Module", node: modNode });
        } else if (tag === "NumericArg" && attrs.RefId) {
          const top = dynStack[dynStack.length - 1];
          if (top && top.kind === "Module") {
            top.node.numericArgs.push({
              refId: attrs.RefId,
              value: parseIntOpt(attrs.Value),
              allocatorRefId: attrs.AllocatorRefId,
            });
          }
        } else if (tag === "Repeat") {
          const repNode: Extract<KnxDynamicNode, { type: "Repeat" }> = {
            type: "Repeat",
            id: attrs.Id ?? "",
            parameterRefId: attrs.ParameterRefId,
            count: parseIntOpt(attrs.Count),
            children: [],
          };
          pushDynChild(repNode);
          dynStack.push({ kind: "Repeat", tag: "Repeat", node: repNode });
        } else if (tag === "ParameterSeparator") {
          pushDynChild({
            type: "Separator",
            id: attrs.Id,
            text: attrs.Text ?? "",
            uiHint: attrs.UIHint,
            ...(attrs.Cell ? { cell: attrs.Cell } : {}),
          });
        } else if (tag === "Row") {
          for (let i = dynStack.length - 1; i >= 0; i--) {
            const frame = dynStack[i];
            if (frame.kind === "Container") {
              if (!frame.node.rows) frame.node.rows = [];
              frame.node.rows.push({
                ...(attrs.Id ? { id: attrs.Id } : {}),
                ...(attrs.Name ? { name: attrs.Name } : {}),
                ...(attrs.Text !== undefined ? { text: attrs.Text } : {}),
                ...(attrs.CollapseIfEmpty !== undefined
                  ? { collapseIfEmpty: parseBool(attrs.CollapseIfEmpty, false) }
                  : {}),
              });
              break;
            }
          }
        } else if (tag === "Column") {
          for (let i = dynStack.length - 1; i >= 0; i--) {
            const frame = dynStack[i];
            if (frame.kind === "Container") {
              if (!frame.node.columns) frame.node.columns = [];
              frame.node.columns.push({
                ...(attrs.Id ? { id: attrs.Id } : {}),
                ...(attrs.Name ? { name: attrs.Name } : {}),
                ...(attrs.Text !== undefined ? { text: attrs.Text } : {}),
                ...(attrs.Width ? { width: attrs.Width } : {}),
              });
              break;
            }
          }
        } else if (
          tag === "Channel" ||
          tag === "ChannelIndependentBlock" ||
          tag === "ParameterBlock" ||
          tag === "ComObjectParameterBlock"
        ) {
          const safeTag =
            tag === "Channel"
              ? "Channel"
              : tag === "ChannelIndependentBlock"
                ? "ChannelIndependentBlock"
                : tag === "ParameterBlock"
                  ? "ParameterBlock"
                  : "ComObjectParameterBlock";
          const layout =
            attrs.Layout === "Grid" || attrs.Layout === "Table" || attrs.Layout === "List"
              ? attrs.Layout
              : undefined;
          const container: Extract<KnxDynamicNode, { type: "Container" }> = {
            type: "Container",
            tag: safeTag,
            id: attrs.Id,
            name: attrs.Name,
            text: attrs.Text,
            textParameterRefId: attrs.TextParameterRefId,
            access: attrs.Access,
            ...(attrs.Inline !== undefined ? { inline: parseBool(attrs.Inline, false) } : {}),
            ...(layout ? { layout } : {}),
            ...(attrs.Cell ? { cell: attrs.Cell } : {}),
            children: [],
          };
          pushDynChild(container);
          dynStack.push({ kind: "Container", tag: safeTag, node: container });
        }
        return;
      }

      // ---- ModuleDef ----
      if (tag === "ModuleDef" && attrs.Id) {
        currentModuleDef = {
          id: attrs.Id,
          name: attrs.Name ?? attrs.Id,
          arguments: [],
          parameters: new Map(),
          parameterRefs: new Map(),
          comObjects: new Map(),
          comObjectRefs: new Map(),
          parameterCalculations: [],
          dynamic: [],
        };
        app.moduleDefs.set(currentModuleDef.id, currentModuleDef);
        return;
      }
      if (currentModuleDef && tag === "Argument" && attrs.Id) {
        currentModuleDef.arguments.push({
          id: attrs.Id,
          name: attrs.Name ?? "",
          allocates: parseIntOpt(attrs.Allocates),
          baseValue: parseIntOpt(attrs.BaseValue),
        });
        return;
      }

      // ---- Code Segments ----
      if (tag === "RelativeSegment" || tag === "AbsoluteSegment") {
        currentSegment = {
          kind: tag,
          attrs,
          dataChunks: [],
          maskChunks: [],
        };
        return;
      }
      if (currentSegment && (tag === "Data" || tag === "Mask")) {
        currentSegmentChild = tag;
        return;
      }

      // ---- Static Tables, Extension (DCA/Plugins) & Options ----
      if (tag === "AddressTable") {
        const maxEntries = parseIntOpt(attrs.MaxEntries) ?? app.addressTableMaxEntries;
        app.addressTableMaxEntries = maxEntries;
        app.addressTable = {
          codeSegment: attrs.CodeSegment || undefined,
          offset: parseIntOpt(attrs.Offset) ?? 0,
          maxEntries,
        };
        return;
      }
      if (tag === "AssociationTable") {
        const maxEntries = parseIntOpt(attrs.MaxEntries) ?? app.associationTableMaxEntries;
        app.associationTableMaxEntries = maxEntries;
        app.associationTable = {
          codeSegment: attrs.CodeSegment || undefined,
          offset: parseIntOpt(attrs.Offset) ?? 0,
          maxEntries,
        };
        return;
      }
      if (tag === "ComObjectTable") {
        if (attrs.CodeSegment || attrs.Offset !== undefined) {
          app.comObjectTable = {
            codeSegment: attrs.CodeSegment || undefined,
            offset: parseIntOpt(attrs.Offset) ?? 0,
          };
        }
        return;
      }
      if (tag === "Extension") {
        inExtension = !selfClosing;
        const ext = app.extension!;
        const reqExt = parseBool(attrs.RequiresExternalSoftware, false);
        const dlPlugin = attrs.EtsDownloadPlugin?.trim() || undefined;
        const uiPlugin = attrs.EtsUiPlugin?.trim() || undefined;
        const dataHandler = attrs.EtsDataHandler?.trim() || undefined;
        if (reqExt) ext.requiresExternalSoftware = true;
        if (dlPlugin) ext.etsDownloadPlugin = dlPlugin;
        if (uiPlugin) ext.etsUiPlugin = uiPlugin;
        if (dataHandler) ext.etsDataHandler = dataHandler;
        ext.hasDownloadPlugin = Boolean(
          ext.etsDownloadPlugin || ext.etsDataHandler || ext.requiresExternalSoftware || ext.downloadInfoIncomplete,
        );
        ext.hasUiPlugin = Boolean(
          ext.etsUiPlugin || ext.requiresExternalSoftware || ext.pluginParameterTypeIds.length > 0,
        );
        ext.requiresDca = ext.hasDownloadPlugin || ext.hasUiPlugin;
        return;
      }
      if (inExtension && tag === "Baggage" && attrs.RefId) {
        if (!app.extension!.baggageRefIds.includes(attrs.RefId)) {
          app.extension!.baggageRefIds.push(attrs.RefId);
        }
        return;
      }
      if (tag === "Options") {
        app.options = {
          parameterByteOrder: attrs.ParameterByteOrder === "LittleEndian" ? "LittleEndian" : "BigEndian",
          textParameterEncoding: attrs.TextParameterEncoding ?? "us-ascii",
          textParameterZeroTerminate: parseBool(attrs.TextParameterZeroTerminate, false),
          preferPartialDownloadIfApplicationLoaded: parseBool(attrs.PreferPartialDownloadIfApplicationLoaded, false),
          downloadInvisibleParameters: attrs.DownloadInvisibleParameters,
          supportsExtendedMemoryServices: parseBool(attrs.SupportsExtendedMemoryServices, false),
          supportsExtendedPropertyServices: parseBool(attrs.SupportsExtendedPropertyServices, false),
          comparable: attrs.Comparable !== undefined ? parseBool(attrs.Comparable, false) : undefined,
          reconstructable: attrs.Reconstructable !== undefined ? parseBool(attrs.Reconstructable, false) : undefined,
          legacyPatchManufacturerIdInTaskSegment:
            attrs.LegacyPatchManufacturerIdInTaskSegment !== undefined
              ? parseBool(attrs.LegacyPatchManufacturerIdInTaskSegment, false)
              : undefined,
          setObjectTableLengthAlwaysToOne:
            attrs.SetObjectTableLengthAlwaysToOne !== undefined
              ? parseBool(attrs.SetObjectTableLengthAlwaysToOne, false)
              : undefined,
          legacyNoMemoryVerifyMode:
            attrs.LegacyNoMemoryVerifyMode !== undefined ? parseBool(attrs.LegacyNoMemoryVerifyMode, false) : undefined,
        };
        return;
      }

      // ---- Allocators ----
      if (tag === "Allocator" && attrs.Id) {
        const alloc: KnxAllocatorDef = {
          id: attrs.Id,
          name: attrs.Name ?? attrs.Id,
          start: parseIntOpt(attrs.Start) ?? 0,
          maxInclusive: parseIntOpt(attrs.maxInclusive) ?? 0,
        };
        app.allocators.set(alloc.id, alloc);
        return;
      }

      // ---- ParameterTypes ----
      if (tag === "ParameterType" && attrs.Id) {
        if (attrs.Plugin && attrs.Plugin.trim() !== "") {
          const ext = app.extension!;
          if (!ext.pluginParameterTypeIds.includes(attrs.Id)) {
            ext.pluginParameterTypeIds.push(attrs.Id);
          }
          ext.hasUiPlugin = true;
          ext.requiresDca = true;
        }
        currentParamType = {
          id: attrs.Id,
          name: attrs.Name ?? attrs.Id,
          detail: { kind: "None" },
        };
        app.parameterTypes.set(currentParamType.id, currentParamType);
        currentRestrictionEnums = null;
        return;
      }
      if (currentParamType) {
        if (tag === "TypeNumber") {
          currentParamType.detail = {
            kind: "Number",
            sizeInBit: parseIntOpt(attrs.SizeInBit) ?? 8,
            numberType: attrs.Type === "signedInt" ? "signedInt" : attrs.Type === "float" ? "float" : "unsignedInt",
            minInclusive: parseFloatOpt(attrs.minInclusive),
            maxInclusive: parseFloatOpt(attrs.maxInclusive),
            uiHint: attrs.UIHint,
          };
          return;
        }
        if (tag === "TypeRestriction") {
          const enums: KnxEnumerationValue[] = [];
          currentRestrictionEnums = enums;
          currentParamType.detail = {
            kind: "Restriction",
            base: attrs.Base === "BinaryValue" ? "BinaryValue" : "Value",
            sizeInBit: parseIntOpt(attrs.SizeInBit) ?? 8,
            enumerations: enums,
            ...(attrs.UIHint ? { uiHint: attrs.UIHint } : {}),
          };
          return;
        }
        if (tag === "Enumeration" && currentRestrictionEnums) {
          currentRestrictionEnums.push({
            id: attrs.Id ?? "",
            text: attrs.Text ?? "",
            value: parseIntOpt(attrs.Value) ?? 0,
            ...(attrs.Icon ? { icon: attrs.Icon } : {}),
            ...(attrs.PictureAlignment ? { pictureAlignment: attrs.PictureAlignment } : {}),
            binaryValue: attrs.BinaryValue ? Buffer.from(attrs.BinaryValue, "base64") : undefined,
          });
          return;
        }
        if (tag === "TypeFloat") {
          const encoding = attrs.Encoding ?? "IEEE-754 Single";
          const sizeInBit = encoding === "DPT 9" ? 16 : encoding === "IEEE-754 Double" ? 64 : 32;
          currentParamType.detail = {
            kind: "Float",
            encoding,
            sizeInBit,
            minInclusive: parseFloatOpt(attrs.minInclusive),
            maxInclusive: parseFloatOpt(attrs.maxInclusive),
            ...(attrs.DisplayFormat ? { displayFormat: attrs.DisplayFormat } : {}),
          };
          return;
        }
        if (tag === "TypeText") {
          currentParamType.detail = {
            kind: "Text",
            sizeInBit: parseIntOpt(attrs.SizeInBit) ?? 0,
            pattern: attrs.Pattern,
          };
          return;
        }
        if (tag === "TypePicture") {
          currentParamType.detail = { kind: "Picture", refId: attrs.RefId };
          return;
        }
        if (tag === "TypeNone") {
          currentParamType.detail = { kind: "None" };
          return;
        }
        if (tag === "TypeRawData") {
          currentParamType.detail = { kind: "RawData", maxSize: parseIntOpt(attrs.MaxSize) };
          return;
        }
        if (tag === "TypeColor") {
          currentParamType.detail = {
            kind: "Color",
            space: attrs.Space,
            sizeInBit: attrs.Space === "RGBW" ? 32 : 24,
          };
          return;
        }
        if (tag === "TypeTime") {
          currentParamType.detail = {
            kind: "Time",
            sizeInBit: parseIntOpt(attrs.SizeInBit) ?? 16,
            unit: attrs.Unit,
          };
          return;
        }
        if (tag === "TypeIPAddress") {
          currentParamType.detail = {
            kind: "IPAddress",
            version: attrs.Version ?? "IPv4",
            sizeInBit: attrs.Version === "IPv6" ? 128 : 32,
          };
          return;
        }
      }

      // ---- Parameters & Unions ----
      if (tag === "Union") {
        unionCounter++;
        currentUnion = {
          id: `U-${unionCounter}`,
          sizeInBit: parseIntOpt(attrs.SizeInBit) ?? 8,
          params: [],
        };
        return;
      }
      if (tag === "Parameter" && attrs.Id) {
        const param: KnxParameterDef = {
          id: attrs.Id,
          name: attrs.Name ?? attrs.Id,
          text: attrs.Text ?? attrs.Name ?? "",
          parameterTypeId: attrs.ParameterType ?? "",
          defaultValue: attrs.Value ?? "",
          access: attrs.Access,
          suffixText: attrs.SuffixText,
        };
        if (currentUnion) {
          param.unionId = currentUnion.id;
          param.unionSizeInBit = currentUnion.sizeInBit;
          param.unionOffset = parseIntOpt(attrs.Offset) ?? 0;
          param.unionBitOffset = parseIntOpt(attrs.BitOffset) ?? 0;
          param.defaultUnionParameter = parseBool(attrs.DefaultUnionParameter, false);
          if (currentUnion.memory) {
            param.memory = {
              codeSegment: currentUnion.memory.codeSegment,
              offset: currentUnion.memory.offset + param.unionOffset,
              bitOffset: currentUnion.memory.bitOffset + param.unionBitOffset,
              baseOffset: currentUnion.memory.baseOffset,
            };
          }
          currentUnion.params.push(param);
        }
        currentParam = param;
        targetParams().set(param.id, param);
        return;
      }
      if (tag === "Memory") {
        const mem: KnxMemoryLocation = {
          codeSegment: attrs.CodeSegment ?? "",
          offset: parseIntOpt(attrs.Offset) ?? 0,
          bitOffset: parseIntOpt(attrs.BitOffset) ?? 0,
          baseOffset: attrs.BaseOffset,
        };
        if (currentParam) {
          currentParam.memory = mem;
        } else if (currentUnion) {
          currentUnion.memory = mem;
          for (const up of currentUnion.params) {
            up.memory = {
              codeSegment: mem.codeSegment,
              offset: mem.offset + (up.unionOffset ?? 0),
              bitOffset: mem.bitOffset + (up.unionBitOffset ?? 0),
              baseOffset: mem.baseOffset,
            };
          }
        }
        return;
      }
      if (tag === "Property" && currentParam) {
        const prop: KnxPropertyLocation = {
          objectIndex: parseIntOpt(attrs.ObjectIndex),
          objectType: parseIntOpt(attrs.ObjectType),
          occurrence: parseIntOpt(attrs.Occurrence),
          propertyId: parseIntOpt(attrs.PropertyId) ?? 0,
          offset: parseIntOpt(attrs.Offset) ?? 0,
          bitOffset: parseIntOpt(attrs.BitOffset) ?? 0,
        };
        currentParam.property = prop;
        return;
      }

      // ---- ParameterRefs ----
      if (tag === "ParameterRef" && attrs.Id && attrs.RefId) {
        const ref: KnxParameterRefDef = {
          id: attrs.Id,
          refId: attrs.RefId,
          name: attrs.Name,
          text: attrs.Text,
          value: attrs.Value,
          access: attrs.Access,
          suffixText: attrs.SuffixText,
        };
        targetParamRefs().set(ref.id, ref);
        return;
      }

      // ---- ParameterCalculations ----
      if (tag === "ParameterCalculation" && attrs.Id) {
        currentCalc = {
          id: attrs.Id,
          name: attrs.Name ?? attrs.Id,
          language: attrs.Language ?? "JavaScript",
          lrTransformationFunc: attrs.LRTransformationFunc,
          rlTransformationFunc: attrs.RLTransformationFunc,
          lrTransformationParameters: attrs.LRTransformationParameters,
          rlTransformationParameters: attrs.RLTransformationParameters,
          lParameters: [],
          rParameters: [],
        };
        targetCalcs().push(currentCalc);
        return;
      }
      if (currentCalc) {
        if (tag === "LRTransformation") {
          currentCalcSection = "LR";
          calcTextChunks = [];
          return;
        }
        if (tag === "RLTransformation") {
          currentCalcSection = "RL";
          calcTextChunks = [];
          return;
        }
        if (tag === "LParameters") {
          currentCalcSection = "LParams";
          return;
        }
        if (tag === "RParameters") {
          currentCalcSection = "RParams";
          return;
        }
        if (tag === "ParameterRefRef" && attrs.RefId) {
          const binding: KnxCalculationParamBinding = {
            refId: attrs.RefId,
            aliasName: attrs.AliasName ?? attrs.RefId,
          };
          if (currentCalcSection === "LParams") currentCalc.lParameters.push(binding);
          else if (currentCalcSection === "RParams") currentCalc.rParameters.push(binding);
          return;
        }
      }

      // ---- ComObjectTable & ComObjectRefs ----
      if (tag === "ComObject" && attrs.Id) {
        const co: KnxComObjectDef = {
          id: attrs.Id,
          number: parseIntOpt(attrs.Number) ?? 0,
          name: attrs.Name ?? attrs.Id,
          text: attrs.Text ?? "",
          functionText: attrs.FunctionText ?? "",
          objectSize: attrs.ObjectSize ?? "1 Bit",
          datapointType: attrs.DatapointType,
          priority: parsePriority(attrs.Priority),
          communicationFlag: parseFlag(attrs.CommunicationFlag, "Enabled"),
          readFlag: parseFlag(attrs.ReadFlag, "Disabled"),
          writeFlag: parseFlag(attrs.WriteFlag, "Disabled"),
          transmitFlag: parseFlag(attrs.TransmitFlag, "Disabled"),
          updateFlag: parseFlag(attrs.UpdateFlag, "Disabled"),
          readOnInitFlag: parseFlag(attrs.ReadOnInitFlag, "Disabled"),
          baseNumber: attrs.BaseNumber,
        };
        targetComObjects().set(co.id, co);
        return;
      }
      if (tag === "ComObjectRef" && attrs.Id && attrs.RefId) {
        const cor: KnxComObjectRefDef = {
          id: attrs.Id,
          refId: attrs.RefId,
          name: attrs.Name,
          text: attrs.Text,
          functionText: attrs.FunctionText,
          objectSize: attrs.ObjectSize,
          datapointType: attrs.DatapointType,
          priority: attrs.Priority ? parsePriority(attrs.Priority) : undefined,
          communicationFlag: attrs.CommunicationFlag ? parseFlag(attrs.CommunicationFlag, "Enabled") : undefined,
          readFlag: attrs.ReadFlag ? parseFlag(attrs.ReadFlag, "Disabled") : undefined,
          writeFlag: attrs.WriteFlag ? parseFlag(attrs.WriteFlag, "Disabled") : undefined,
          transmitFlag: attrs.TransmitFlag ? parseFlag(attrs.TransmitFlag, "Disabled") : undefined,
          updateFlag: attrs.UpdateFlag ? parseFlag(attrs.UpdateFlag, "Disabled") : undefined,
          readOnInitFlag: attrs.ReadOnInitFlag ? parseFlag(attrs.ReadOnInitFlag, "Disabled") : undefined,
          textParameterRefId: attrs.TextParameterRefId,
        };
        targetComObjectRefs().set(cor.id, cor);
        return;
      }

      // ---- LoadProcedures ----
      if (tag === "LoadProcedure") {
        currentLoadProc = {
          mergeId: parseIntOpt(attrs.MergeId),
          steps: [],
        };
        app.loadProcedures.push(currentLoadProc);
        return;
      }
      if (currentLoadProc && tag.startsWith("LdCtrl")) {
        currentLoadProc.steps.push(detachLdCtrlStep(tag, attrs));
        return;
      }

      // ---- Script ----
      if (tag === "Script" && !selfClosing) {
        inScript = true;
        scriptChunks = [];
        return;
      }
    },
    shouldReadText() {
      return (
        (currentSegment !== null && (currentSegmentChild === "Data" || currentSegmentChild === "Mask")) ||
        (currentCalc !== null && (currentCalcSection === "LR" || currentCalcSection === "RL")) ||
        inScript
      );
    },
    onText(text) {
      if (currentSegment && currentSegmentChild === "Data") {
        currentSegment.dataChunks.push(text);
      } else if (currentSegment && currentSegmentChild === "Mask") {
        currentSegment.maskChunks.push(text);
      } else if (currentCalc && (currentCalcSection === "LR" || currentCalcSection === "RL")) {
        calcTextChunks.push(text);
      } else if (inScript) {
        scriptChunks.push(text);
      }
    },
    onEndElement(tag) {
      if (tag === "TranslationElement") {
        currentTranslationRefId = null;
        return;
      }

      if (inDynamic) {
        if (tag === "Dynamic") {
          inDynamic = false;
          dynStack.length = 0;
        } else if (
          tag === "choose" ||
          tag === "when" ||
          tag === "Repeat" ||
          tag === "Module" ||
          tag === "Channel" ||
          tag === "ChannelIndependentBlock" ||
          tag === "ParameterBlock" ||
          tag === "ComObjectParameterBlock"
        ) {
          if (dynStack.length > 1 && dynStack[dynStack.length - 1].tag === tag) {
            dynStack.pop();
          }
        }
        return;
      }

      if (tag === "ApplicationProgram") {
        if (app && translationsMap && translationsMap.size > 0) {
          app.translations = translationsMap;
        }
        app = null;
        return;
      }
      if (tag === "ModuleDef") {
        currentModuleDef = null;
        return;
      }
      if (currentSegment && (tag === "Data" || tag === "Mask")) {
        currentSegmentChild = null;
        return;
      }
      if (currentSegment && (tag === "RelativeSegment" || tag === "AbsoluteSegment")) {
        const a = currentSegment.attrs;
        const size = parseIntOpt(a.Size) ?? 0;
        const rawDataStr = currentSegment.dataChunks.join("");
        const rawMaskStr = currentSegment.maskChunks.join("");
        let dataBuf = rawDataStr.length > 0 ? Buffer.from(rawDataStr, "base64") : Buffer.alloc(size);
        if (size > 0 && dataBuf.length < size) {
          const padded = Buffer.alloc(size);
          dataBuf.copy(padded, 0);
          dataBuf = padded;
        }
        let maskBuf: Buffer | undefined;
        if (rawMaskStr.length > 0) {
          const decodedMask = Buffer.from(rawMaskStr, "base64");
          if (decodedMask.length > 0) {
            maskBuf = decodedMask;
            if (size > 0 && maskBuf.length < size) {
              const padded = Buffer.alloc(size);
              maskBuf.copy(padded, 0);
              maskBuf = padded;
            }
          }
        }
        const seg: KnxCodeSegment = {
          kind: currentSegment.kind,
          id: a.Id ?? "",
          name: a.Name,
          size: size || dataBuf.length,
          loadStateMachine: parseIntOpt(a.LoadStateMachine),
          offset: parseIntOpt(a.Offset) ?? 0,
          address: parseIntOpt(a.Address),
          memoryType: a.MemoryType,
          userMemory: a.UserMemory !== undefined ? parseBool(a.UserMemory, false) : undefined,
          data: dataBuf,
          mask: maskBuf,
        };
        if (app && seg.id) {
          app.codeSegments.set(seg.id, seg);
        }
        currentSegment = null;
        currentSegmentChild = null;
        return;
      }
      if (tag === "Extension") {
        inExtension = false;
        return;
      }
      if (tag === "ParameterType") {
        currentParamType = null;
        currentRestrictionEnums = null;
        return;
      }
      if (tag === "Parameter") {
        currentParam = null;
        return;
      }
      if (tag === "Union") {
        currentUnion = null;
        return;
      }
      if (tag === "LRTransformation" && currentCalc) {
        const code = calcTextChunks.join("").trim();
        if (code) currentCalc.lrTransformation = code;
        currentCalcSection = null;
        calcTextChunks = [];
        return;
      }
      if (tag === "RLTransformation" && currentCalc) {
        const code = calcTextChunks.join("").trim();
        if (code) currentCalc.rlTransformation = code;
        currentCalcSection = null;
        calcTextChunks = [];
        return;
      }
      if (tag === "LParameters" || tag === "RParameters") {
        currentCalcSection = null;
        return;
      }
      if (tag === "ParameterCalculation") {
        currentCalc = null;
        currentCalcSection = null;
        return;
      }
      if (tag === "LoadProcedure") {
        currentLoadProc = null;
        return;
      }
      if (tag === "Script" && inScript) {
        inScript = false;
        const code = scriptChunks.join("").trim();
        if (app && code) {
          app.script = app.script ? `${app.script}\n${code}` : code;
        }
        scriptChunks = [];
      }
    },
  });

  for (const a of apps) {
    a.availableLanguages = [...foundLanguages];
    if (translationsMap && translationsMap.size > 0) {
      if (!a.translations) a.translations = translationsMap;
      a.loadedLanguage = wantedLanguage;
    } else if (wantedLanguage && foundLanguages.includes(wantedLanguage)) {
      a.loadedLanguage = wantedLanguage;
    }
  }

  return apps;
}

/**
 * Streaming loader & parser for official KNX `.knxprod` product database archives.
 */
export class KnxProdParser {
  /**
   * Parses a `.knxprod` archive from disk.
   */
  public static async parseFile(filePath: string, options: KnxProdParseOptions = {}): Promise<ParsedKnxProd> {
    const zip = ZipReader.fromFile(filePath);
    return this.parseZip(zip, path.basename(filePath), options);
  }

  /**
   * Parses a `.knxprod` archive from an in-memory `Buffer`.
   */
  public static async parseBuffer(
    buffer: Buffer,
    options: KnxProdParseOptions = {},
    sourceName?: string,
  ): Promise<ParsedKnxProd> {
    const zip = ZipReader.fromBuffer(buffer);
    return this.parseZip(zip, sourceName, options);
  }

  private static async parseZip(
    zip: ZipReader,
    sourceName: string | undefined,
    options: KnxProdParseOptions,
  ): Promise<ParsedKnxProd> {
    const entries = zip.listEntries();

    // 1. Parse knx_master.xml MaskVersions
    let maskVersions = new Map<string, KnxMaskVersion>();
    const masterEntry = entries.find((e) => e.fileName.toLowerCase() === "knx_master.xml");
    if (masterEntry) {
      maskVersions = parseKnxMasterMaskVersions(zip.readEntryText(masterEntry.fileName));
    }

    // 2. Parse M-xxxx/Hardware.xml & M-xxxx/Baggages.xml
    const hardware: KnxHardwareInfo[] = [];
    const baggages: KnxProdBaggageEntry[] = [];
    const entrySizeByPathLower = new Map<string, { fileName: string; size: number }>();
    for (const e of entries) {
      entrySizeByPathLower.set(e.fileName.toLowerCase(), { fileName: e.fileName, size: e.uncompressedSize });
    }
    for (const entry of entries) {
      if (/(^|\/)Hardware\.xml$/i.test(entry.fileName)) {
        hardware.push(...parseHardwareXml(zip.readEntryText(entry.fileName)));
      } else if (/(^|\/)Baggages\.xml$/i.test(entry.fileName)) {
        const mfrMatch = /(M-[0-9A-Fa-f]{4})\//i.exec(entry.fileName);
        const mfr = mfrMatch ? mfrMatch[1].toUpperCase() : "M-0000";
        for (const bg of parseKnxProdBaggagesXml(zip.readEntryText(entry.fileName), mfr)) {
          const hit = entrySizeByPathLower.get(bg.zipEntryPath.toLowerCase());
          if (hit) {
            bg.zipEntryPath = hit.fileName;
            bg.size = hit.size;
          }
          baggages.push(bg);
        }
      }
    }

    // 3. Stream-parse M-xxxx/M-xxxx_A-*.xml ApplicationPrograms
    const applications: KnxApplicationProgram[] = [];
    for (const entry of entries) {
      if (/M-[0-9A-Fa-f]{4}_A-[^/]+\.xml$/i.test(entry.fileName)) {
        const stream = zip.createEntryStream(entry.fileName);
        const parsedApps = await parseApplicationProgramStream(stream, options);
        applications.push(...parsedApps);
      }
    }

    const firstApp = applications[0];
    const mfrRefId =
      firstApp?.manufacturerRefId ??
      entries.map((e) => /(M-[0-9A-Fa-f]{4})\//.exec(e.fileName)?.[1]).find(Boolean) ??
      "M-0000";
    const manufacturerId = firstApp?.manufacturerId ?? parseManufacturerId(mfrRefId);

    const baggageById = new Map<string, KnxProdBaggageEntry>();
    const baggageByPathLower = new Map<string, KnxProdBaggageEntry>();
    const baggageByNameLower = new Map<string, KnxProdBaggageEntry>();
    for (const bg of baggages) {
      if (!baggageById.has(bg.id)) baggageById.set(bg.id, bg);
      const pathLower = bg.zipEntryPath.toLowerCase();
      if (!baggageByPathLower.has(pathLower)) baggageByPathLower.set(pathLower, bg);
      const nameLower = bg.name.toLowerCase();
      if (!baggageByNameLower.has(nameLower)) baggageByNameLower.set(nameLower, bg);
    }

    const rawBaggageByPathLower = new Map<string, string>();
    const rawBaggageByBaseLower = new Map<string, string>();
    for (const e of entries) {
      const lower = e.fileName.toLowerCase();
      if (lower.includes("/baggages/")) {
        if (!rawBaggageByPathLower.has(lower)) rawBaggageByPathLower.set(lower, e.fileName);
        const baseLower = path.basename(e.fileName).toLowerCase();
        if (!rawBaggageByBaseLower.has(baseLower)) rawBaggageByBaseLower.set(baseLower, e.fileName);
      }
    }

    const readBaggage = (refIdOrName: string): KnxExtractedBaggage | undefined => {
      const q = refIdOrName.trim();
      const qLower = q.toLowerCase();
      const meta = baggageById.get(q) ?? baggageByPathLower.get(qLower) ?? baggageByNameLower.get(qLower);
      if (meta) {
        const hit = entrySizeByPathLower.get(meta.zipEntryPath.toLowerCase());
        if (!hit) return undefined;
        const buf = zip.readEntryBuffer(hit.fileName);
        return {
          ...meta,
          filename: meta.name,
          size: buf.length,
          buffer: buf,
        };
      }
      // Fallback: match raw ZIP path under Baggages/
      const rawHitFileName = rawBaggageByPathLower.get(qLower) ?? rawBaggageByBaseLower.get(qLower);
      if (!rawHitFileName) return undefined;
      const buf = zip.readEntryBuffer(rawHitFileName);
      const fname = path.basename(rawHitFileName);
      return {
        id: q,
        manufacturerId: mfrRefId,
        targetPath: path.dirname(rawHitFileName),
        name: fname,
        filename: fname,
        zipEntryPath: rawHitFileName,
        mimeType: guessMimeTypeFromFilename(fname),
        size: buf.length,
        buffer: buf,
      };
    };

    const readIcon = createKnxProdIconReader(baggages, readBaggage);

    return {
      sourceName,
      manufacturerId,
      manufacturerRefId: mfrRefId,
      hardware,
      applications,
      maskVersions,
      baggages,
      readBaggage,
      readIcon,
    };
  }
}
