// frontend/js/ui/xml/XmlUiSchemaValidator.js
// Pure-JS XML parser & strict schema validator for centralized Aion Web Engine XML UI definitions.
// Works identically in Browser and Node.js test environments with deterministic diagnostics and controlled fallback.

const VALID_ANCHORS = new Set([
  'top-left', 'top-center', 'top-right',
  'center-left', 'center', 'center-right',
  'bottom-left', 'bottom-center', 'bottom-right',
  'cursor'
]);

const VALID_EDGES = new Set(['left', 'right', 'top', 'bottom']);
const VALID_ALIGNS = new Set(['left', 'right', 'top', 'bottom', 'center']);

const XML_ENTITIES = {
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  amp: '&'
};

export function decodeXmlEntities(str) {
  return String(str ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const n = parseInt(code.slice(2), 16);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    if (code.startsWith('#')) {
      const n = parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return XML_ENTITIES[code] !== undefined ? XML_ENTITIES[code] : m;
  });
}

export function parseXmlDocument(xmlText, sourceName = 'inline.xml') {
  const src = String(xmlText ?? '');
  const errors = [];
  const stack = [];
  let root = null;
  let idx = 0;
  let line = 1;

  const advanceLine = (chunk) => {
    for (let i = 0; i < chunk.length; i++) {
      if (chunk.charCodeAt(i) === 10) line++;
    }
  };

  while (idx < src.length) {
    const lt = src.indexOf('<', idx);
    if (lt < 0) {
      const tail = src.slice(idx).trim();
      if (tail && stack.length > 0) {
        stack[stack.length - 1].text = (stack[stack.length - 1].text || '') + decodeXmlEntities(tail);
      }
      break;
    }
    if (lt > idx) {
      const textChunk = src.slice(idx, lt);
      advanceLine(textChunk);
      const trimmed = textChunk.trim();
      if (trimmed && stack.length > 0) {
        stack[stack.length - 1].text = (stack[stack.length - 1].text || '') + decodeXmlEntities(trimmed);
      }
    }

    // Comment
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      if (end < 0) {
        errors.push({ source: sourceName, line, code: 'UNCLOSED_COMMENT', message: 'Unclosed XML comment' });
        break;
      }
      advanceLine(src.slice(lt, end + 3));
      idx = end + 3;
      continue;
    }

    // Processing instruction / XML declaration
    if (src.startsWith('<?', lt)) {
      const end = src.indexOf('?>', lt + 2);
      if (end < 0) {
        errors.push({ source: sourceName, line, code: 'UNCLOSED_PI', message: 'Unclosed XML declaration' });
        break;
      }
      advanceLine(src.slice(lt, end + 2));
      idx = end + 2;
      continue;
    }

    // Closing tag
    if (src.startsWith('</', lt)) {
      const gt = src.indexOf('>', lt + 2);
      if (gt < 0) {
        errors.push({ source: sourceName, line, code: 'UNCLOSED_CLOSE_TAG', message: 'Unclosed closing tag' });
        break;
      }
      const closeName = src.slice(lt + 2, gt).trim();
      const top = stack.pop();
      if (!top || top.tag !== closeName) {
        errors.push({
          source: sourceName,
          line,
          code: 'MISMATCHED_TAG',
          message: `Mismatched closing tag </${closeName}> (expected ${top ? `</${top.tag}>` : 'none'})`
        });
      }
      advanceLine(src.slice(lt, gt + 1));
      idx = gt + 1;
      continue;
    }

    // Opening or self-closing tag (respecting quoted attributes containing '>')
    let cursor = lt + 1;
    let inQuote = null;
    let gt = -1;
    while (cursor < src.length) {
      const ch = src[cursor];
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        gt = cursor;
        break;
      }
      cursor++;
    }
    if (gt < 0) {
      errors.push({ source: sourceName, line, code: 'UNCLOSED_OPEN_TAG', message: 'Unclosed opening tag' });
      break;
    }

    const rawTag = src.slice(lt + 1, gt);
    const selfClosing = /\/\s*$/.test(rawTag);
    const inner = selfClosing ? rawTag.replace(/\/\s*$/, '').trim() : rawTag.trim();
    const nameMatch = /^([A-Za-z_][\w:.-]*)/.exec(inner);
    if (!nameMatch) {
      errors.push({ source: sourceName, line, code: 'INVALID_TAG_NAME', message: `Invalid tag header: <${inner.slice(0, 32)}>` });
      advanceLine(src.slice(lt, gt + 1));
      idx = gt + 1;
      continue;
    }

    const tag = nameMatch[1];
    const attrs = {};
    const attrStr = inner.slice(tag.length);
    const attrRegex = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = attrRegex.exec(attrStr)) !== null) {
      attrs[m[1]] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
    }

    const node = { tag, attrs, children: [], text: '', line, source: sourceName };
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (!root) {
      root = node;
    } else {
      errors.push({ source: sourceName, line, code: 'MULTIPLE_ROOTS', message: `Multiple XML roots found (<${tag}>)` });
    }
    if (!selfClosing) stack.push(node);

    advanceLine(src.slice(lt, gt + 1));
    idx = gt + 1;
  }

  if (stack.length > 0) {
    errors.push({
      source: sourceName,
      line,
      code: 'UNCLOSED_ELEMENT',
      message: `Unclosed XML element <${stack[stack.length - 1].tag}>`
    });
  }

  return { root, errors };
}

function isTokenExpr(val) {
  return /\$\{[A-Za-z_][\w]*\.[A-Za-z_][\w]*\}/.test(String(val ?? ''));
}

function isValidNumberOrLength(val) {
  if (val === undefined || val === null || val === '') return true;
  const s = String(val).trim();
  if (isTokenExpr(s)) return true;
  return /^-?\d+(?:\.\d+)?(?:px|%|vh|vw)?$/.test(s);
}

export function validateTokenReferences(value, tokenLookup, ctx, errors) {
  const s = String(value ?? '');
  const re = /\$\{([A-Za-z_][\w]*)\.([A-Za-z_][\w]*)\}/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const cat = m[1].toLowerCase();
    const key = m[2];
    if (!tokenLookup?.has?.(`${cat}.${key}`)) {
      errors.push({
        source: ctx.source,
        line: ctx.line || 0,
        code: 'UNKNOWN_TOKEN',
        message: `Unresolved token reference \${${m[1]}.${m[2]}} in ${ctx.label}`
      });
    }
  }
}

export function validateComponentInheritance(componentsMap, errors) {
  for (const [id, comp] of componentsMap.entries()) {
    const visited = new Set([id]);
    let parentId = comp.extends;
    while (parentId) {
      if (!componentsMap.has(parentId)) {
        errors.push({
          source: comp.source || 'components.xml',
          line: comp.line || 0,
          code: 'UNKNOWN_PARENT_COMPONENT',
          message: `Component "${id}" extends unknown component "${parentId}"`
        });
        break;
      }
      if (visited.has(parentId)) {
        errors.push({
          source: comp.source || 'components.xml',
          line: comp.line || 0,
          code: 'INHERITANCE_CYCLE',
          message: `Component inheritance cycle detected at "${id}" -> "${parentId}"`
        });
        break;
      }
      visited.add(parentId);
      parentId = componentsMap.get(parentId).extends;
    }
  }
}

export function validateLayoutElements(elements, { componentsMap, tokenLookup, sourceName = 'layout.xml' } = {}) {
  const errors = [];
  const seenIds = new Set();

  for (const el of elements) {
    const a = el.attrs || {};
    const id = a.id || '';
    if (!id) {
      errors.push({ source: sourceName, line: el.line, code: 'MISSING_ID', message: `<${el.tag}> is missing required "id" attribute` });
    } else if (seenIds.has(id)) {
      errors.push({ source: sourceName, line: el.line, code: 'DUPLICATE_ID', message: `Duplicate element id "${id}"` });
    } else {
      seenIds.add(id);
    }

    if (a.anchor && !VALID_ANCHORS.has(a.anchor)) {
      errors.push({ source: sourceName, line: el.line, code: 'INVALID_ANCHOR', message: `Element "${id}" has invalid anchor "${a.anchor}"` });
    }
    if (a.anchorEdge && !VALID_EDGES.has(a.anchorEdge)) {
      errors.push({ source: sourceName, line: el.line, code: 'INVALID_EDGE', message: `Element "${id}" has invalid anchorEdge "${a.anchorEdge}"` });
    }
    if (a.anchorAlign && !VALID_ALIGNS.has(a.anchorAlign)) {
      errors.push({ source: sourceName, line: el.line, code: 'INVALID_ALIGN', message: `Element "${id}" has invalid anchorAlign "${a.anchorAlign}"` });
    }
    if (a.component && componentsMap && !componentsMap.has(a.component)) {
      errors.push({ source: sourceName, line: el.line, code: 'UNKNOWN_COMPONENT', message: `Element "${id}" references unknown component "${a.component}"` });
    }

    for (const dimKey of ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight', 'offsetX', 'offsetY', 'gap']) {
      if (a[dimKey] !== undefined && !isValidNumberOrLength(a[dimKey])) {
        errors.push({ source: sourceName, line: el.line, code: 'INVALID_DIMENSION', message: `Element "${id}" has invalid ${dimKey}="${a[dimKey]}"` });
      }
    }

    if (a.opacity !== undefined && !isTokenExpr(a.opacity)) {
      const op = Number(a.opacity);
      if (!Number.isFinite(op) || op < 0 || op > 1) {
        errors.push({ source: sourceName, line: el.line, code: 'INVALID_OPACITY', message: `Element "${id}" opacity must be in [0,1], got "${a.opacity}"` });
      }
    }

    if (tokenLookup) {
      for (const [k, v] of Object.entries(a)) {
        validateTokenReferences(v, tokenLookup, { source: sourceName, line: el.line, label: `${id}.${k}` }, errors);
      }
    }
  }

  // Validate anchorTo references & cycles
  const byId = new Map(elements.map((e) => [e.attrs?.id, e]));
  for (const el of elements) {
    const id = el.attrs?.id;
    let dep = el.attrs?.anchorTo;
    const seen = new Set([id]);
    while (dep) {
      if (!byId.has(dep)) {
        errors.push({ source: sourceName, line: el.line, code: 'UNKNOWN_ANCHOR_TARGET', message: `Element "${id}" anchors to unknown "${dep}"` });
        break;
      }
      if (seen.has(dep)) {
        errors.push({ source: sourceName, line: el.line, code: 'ANCHOR_CYCLE', message: `Circular anchorTo dependency involving "${id}" and "${dep}"` });
        break;
      }
      seen.add(dep);
      dep = byId.get(dep)?.attrs?.anchorTo;
    }
  }

  return errors;
}
