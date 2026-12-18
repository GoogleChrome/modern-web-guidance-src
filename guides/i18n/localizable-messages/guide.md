---
name: localizable-messages
description: Structure UI strings, labels, and messages to localize and translate cleanly, with distinct keys for different meanings, movable placeholders, and inline links.
web-feature-ids: []
---

# Localizable messages

## Choose the translation unit

Find the project's messages and follow an existing message from its source through extraction to rendering. Give translators one entry for each independently meaningful message, including its punctuation and spacing. Apply this to validation errors, accessible names, and status announcements as well as visible copy.

Give messages with different meanings separate identities even when their English text matches. For example, the button "Open" expresses an action and the status "Open" describes a state. Use the catalog's context or key mechanism to distinguish them. Add a translator note when the screen, speaker, or meaning of an argument is unclear.

```json
{
  "action.openDocument": {
    "message": "Open",
    "description": "Button label that opens the selected document."
  },
  "status.ticketOpen": {
    "message": "Open",
    "description": "Status badge for an unresolved support ticket."
  },
  "form.emailInvalid": {
    "message": "Enter a valid email address.",
    "description": "Validation error shown below the email input."
  },
  "dialog.closeLabel": {
    "message": "Close dialog",
    "description": "Accessible name (aria-label) for an icon-only close button."
  },
  "transfer.completeAnnouncement": {
    "message": "Transfer complete.",
    "description": "Live-region status announcement after moving an item."
  }
}
```

## Keep substitutions movable

Pass dynamic values as named arguments where supported, or as explicitly indexed arguments in positional formats. For example, express a transfer as one pattern, "Move {item} from {source} to {destination}." A translation can then mention the destination first. Keep articles, prepositions, and punctuation in the pattern. If substituting a translated noun would require an inflected form, give each known item type its own complete message or rephrase so an arbitrary name can stand alone.

```js
// Bad: concatenated fragments lock English word order and split punctuation.
// `${t('move')} ${item} ${t('from')} ${source} ${t('to')} ${destination}.`

// Good: one complete pattern with named placeholders so translations can reorder arguments.
const messages = {
  en: {
    // Keep articles, prepositions, and punctuation inside the pattern.
    'transfer.summary': 'Move {item} from {source} to {destination}.',
    // Give known item types complete messages instead of inflecting a substituted noun.
    'delete.folder': 'Delete this folder?',
    'delete.file': 'Delete this file?',
  },
  'zh-Hans': {
    // Named placeholders let Simplified Chinese place the source before the item.
    'transfer.summary': '将 {source} 中的 {item} 移动到 {destination}。',
    'delete.folder': '确定要删除此文件夹吗？',
    'delete.file': '确定要删除此文件吗？',
  },
};

function formatMessage(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : match
  );
}
```

For a sentence with a link, put its label and surrounding text in one rich-text message, such as `Read the <terms>terms of service</terms> before continuing.` Adapt the marker syntax to the project's formatter. Bind the marker to a link component with an application-controlled destination. Render interpolated user values as text. Check that translators can move the link and change its label together.

```js
// One message contains both the surrounding text and the link label so translators
// can move the link and translate its label together.
const richMessages = {
  en: 'Read the <terms>terms of service</terms> for {workspace} before continuing.',
  'zh-Hans': '继续之前，请阅读 {workspace} 的<terms>服务条款</terms>。',
};

function renderRichMessage(template, values, links) {
  const fragment = document.createDocumentFragment();
  const tokenPattern = /<(\w+)>(.*?)<\/\1>|\{(\w+)\}/g;
  let lastIndex = 0;

  for (const match of template.matchAll(tokenPattern)) {
    if (match.index > lastIndex) {
      // Render literal text as a text node so translation strings cannot inject HTML.
      fragment.append(document.createTextNode(template.slice(lastIndex, match.index)));
    }

    const [, tagName, label, argName] = match;
    if (tagName && Object.hasOwn(links, tagName)) {
      const link = document.createElement('a');
      // Keep the destination application-controlled rather than storing URLs in translations.
      link.href = links[tagName];
      // Render the translated link label as text, not innerHTML.
      link.textContent = label;
      fragment.append(link);
    } else if (argName && Object.hasOwn(values, argName)) {
      // Always render interpolated user values as text to prevent HTML injection.
      fragment.append(document.createTextNode(String(values[argName])));
    } else {
      fragment.append(document.createTextNode(match[0]));
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < template.length) {
    fragment.append(document.createTextNode(template.slice(lastIndex)));
  }
  return fragment;
}
```
