---
name: localizable-messages
description: Use when writing or reviewing translatable UI messages, especially strings assembled from fragments, messages containing counts or names, and sentences with inline links or emphasis.
---

# Localizable messages

## Choose the translation unit

Find the project's messages and follow an existing message from its source through extraction to rendering. Give translators one entry for each independently meaningful message, including its punctuation and spacing. Apply this to validation errors, accessible names, and status announcements as well as visible copy.

Give messages with different meanings separate identities even when their English text matches. For example, the button “Open” expresses an action and the status “Open” describes a state. Use the catalog's context or key mechanism to distinguish them. Add a translator note when the screen, speaker, or meaning of an argument is unclear.

## Keep substitutions movable

Pass dynamic values as named arguments where supported, or as explicitly indexed arguments in positional formats. For example, express a transfer as one pattern, “Move {item} from {source} to {destination}.” A translation can then mention the destination first. Keep articles, prepositions, and punctuation in the pattern. If substituting a translated noun would require an inflected form, give each known item type its own complete message or rephrase so an arbitrary name can stand alone.

For a sentence with a link, put its label and surrounding text in one rich-text message, such as “Read the <terms>terms of service</terms> before continuing.” Adapt the marker syntax to the project's formatter. Bind the marker to a link component with an application-controlled destination. Render interpolated user values as text. Check that translators can move the link and change its label together.
