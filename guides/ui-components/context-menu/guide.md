---
name: context-menu
description: Build a context menu component that displays a list of options or actions for interacting with an element or specific context (e.g. by right clicking).
web-feature-ids:
  - popover
  - anchor-positioning
  - focusgroup
  - invoker-commands
  - toggleevent-source
guides:
  - menu
---

# Context Menu

A context menu provides quick access to actions related to a specific item or region. In a list of items, they are triggered by a single button. They can also be a secondary interaction, triggered by right-clicking or (in some cases) long-pressing, and allow the primary click or touch action to remain dedicated to tasks like selection, navigation, or drag-and-drop.

- **Right-click + Visible Menu Button (Recommended):** Needed when the menu is the primary way to reach those actions on the current view, and supports touch, keyboard, and discoverability.
- **Visible Menu Button Only:** Use if Right-click behavior is not needed.

A Right-click Only option is only accessible when the item can first be selected, and then the same actions are accessible elsewhere (e.g., in a persistent toolbar).

## Implementation

### 1. Shared foundation

Follow the {{ GUIDE_REF("menu") }} guide to create the content of the context menu in a popover.

A context menu should not be reused across multiple items, and each must have a unique ID.

```html
<!-- The menu container -->
<div popover id="context-menu">
  <div focusgroup="menu nomemory" aria-label="Context Menu">
    <button type="button">Edit</button>
    <button type="button">Share</button>
    <button type="button">Delete</button>
  </div>
</div>
```

Use CSS Anchor Positioning to align the popover to its anchor while also preventing the popover from overflowing.

```css
/* Position the popover relative to its anchor */
[popover] {
  margin: 0;
  inset: auto;
  /* Use position-area to align the menu relative to the anchor */
  position-area: block-end span-inline-end;
  position-try: flip-inline, flip-block, flip-start;
}
```

### 2. Method A: Right-Click Trigger (Cursor-Anchored)

To position the menu exactly at the cursor, use an invisible anchor element placed with JavaScript when the user right-clicks. On some platforms (though notably not iOS Safari) this may also be triggered with a long press, but that is not a universal behavior. Put this element inside the element that triggers the context menu, immediately before the visible button.

```html
<span class="menu-anchor"></span>
```

```css
/* An invisible anchor that follows the cursor */
.menu-anchor {
  position: fixed;
  inline-size: 0;
  block-size: 0;
}
```

Listen for the `contextmenu` event to prevent the browser's default menu, and use `pointerup` to capture the coordinates and open the popover. Move the focus to the first enabled button.

{# Maintainers note: popovers can not be shown from within a `contextmenu` event, except in Chrome > 153. See https://github.com/whatwg/html/issues/10905 This is not yet tracked in BCD. https://github.com/mdn/browser-compat-data/issues/30848#issuecomment-6776634631. #}

```js
const card = document.querySelector('.card');
const menuAnchor = card.querySelector('.menu-anchor');
const popover = card.querySelector('#context-menu');

function openContextMenu(e) {
  const x = e.clientX;
  const y = e.clientY;

  // Move the anchor element to the cursor position
  // Use physical rather than logical to match clientX/clientY.
  menuAnchor.style.left = `${x}px`;
  menuAnchor.style.top = `${y}px`;

  // Open the popover and associate it with the anchor source.
  // MANDATORY: Use showPopover({source}) to establish the implicit anchor.
  popover.showPopover({ source: menuAnchor });
  // In the popover's `toggle` event, check for popover in `enterOnOpen`, and move focus to the first button.
  enterOnOpen.add(popover);
}

card.addEventListener('contextmenu', (e) => {
  // Prevent the browser's default context menu
  e.preventDefault();
});

card.addEventListener('pointerup', (e) => {
  // button 2 = right mouse click
  if (!(e.button === 2 || e.ctrlKey)) return;
  openContextMenu(e);
});
```

### 3. Method B: Visible Menu Button (Element-Anchored)

For touch users or general discovery, add a visible button that toggles the same popover. Use the `command` and `commandfor` attributes for a declarative approach. Place the popover element immediately after this `<button>`. 

The button must be a minimum size of 24 by 24 CSS pixels if it is positioned directly on top of interactive content. If the button is not positioned on top of interactive content, there must not be any interactive elements within a 12 pixel radius, and this must not intersect the 24 CSS pixel diameter circle of other undersized targets.

For optimal discoverability, especially for people who use voice control software or have cognitive disabilities, keep the button always visible. Avoid patterns like only showing the button on hover or focus.

```html
<button type="button" 
  command="toggle-popover" 
  commandfor="context-menu"
  aria-haspopup="menu" aria-expanded="false"
  aria-label="Actions for item 1">
  <!-- Visual trigger (e.g. three dots icon) -->
</button>
```

The `command` attribute sets the popover's implicit anchor position, in the same way as the source in `showPopover({source})`. It can be used as an anchor without setting an `anchor-name` or `position-anchor`. In a list of items, include the item's name in the button's `aria-label` so each trigger and `aria-labelledby` menu has a distinct accessible name. Keep the value of `aria-expanded` in sync with the popover's state.

### 4. Differentiating between methods

To differentiate between the source, for instance to adjust the positioning, check `event.source` in the popover's `beforetoggle` event, and set an attribute that can be used for styling.

```js
popover.addEventListener('beforetoggle', (event)=>{
  if (event.newState === "open") {
    popover.setAttribute("source", event.source?.tagName ?? "");
  }
});
```

```css
[popover][source="button" i]{
  position-area: block-end span-inline-start;
}
```

## Fallbacks

{{ FEATURE_FALLBACKS("popover") }}

### Fallback for Invoker Commands

{{ BASELINE_STATUS("invoker-commands") }}

If your Baseline target does not support Invoker Commands, use `popovertarget`.

```html
<button type="button" 
  popovertarget="context-menu"
  aria-haspopup="menu" aria-expanded="false"
  aria-label="Actions for item">
  <!-- Visual trigger (e.g. three dots icon) -->
</button>
```

### Fallback for Anchor Positioning and ToggleEvent source

{{ BASELINE_STATUS("anchor-positioning") }}

If your Baseline target does not support CSS Anchor Positioning, you must manually calculate the `inset` coordinates of the popover in JavaScript. When triggered with a right click, set the insets in `openContextMenu` to the click position. When triggered by a button click, set the insets to the bottom edge of the button. This allows you to differentiate placement based on the trigger, but note that this does not handle overflow. 

```js
const openContextMenu = (event) => {
  const x = event.clientX;
  const y = event.clientY;
  if(CSS.supports("anchor-name: --a") ){
    menuAnchor.style.left = `${x}px`;
    menuAnchor.style.top = `${y}px`;
  } else {
    popover.style.removeProperty('right');
    popover.style.left = `${x}px`;
    popover.style.top = `${y}px`;
  }

  enterOnOpen.add(popover);
  popover.showPopover({ source: menuAnchor });
};

buttonTrigger.addEventListener("click", (event) => {
  const menu = menuFor(buttonTrigger);
  if (!menu) return;
  // Position the dropdown when anchor positioning is not supported.
  if(!CSS.supports("anchor-name: --a")){
    const {right, width, bottom: y} = event.target.getBoundingClientRect();
    const x = document.body.clientWidth - right;
    menu.style.removeProperty('left');
    menu.style.right = `${x}px`;
    menu.style.top = `${y}px`;
  }
});
```

{{ BASELINE_STATUS("toggleevent-source") }}

To differentiate the position based on trigger when `ToggleEvent` source is not available, but anchor positioning is, set the `position-area` in each of the triggers.

```js
const openContextMenu = (event) => {
  const x = event.clientX;
  const y = event.clientY;
  if(CSS.supports("anchor-name: --a") ){
    menuAnchor.style.left = `${x}px`;
    menuAnchor.style.top = `${y}px`;
    if(!('source' in ToggleEvent.prototype)){
      popover.style.setProperty('position-area', 'block-end span-inline-end')
    }
  } 
  // ...
};

buttonTrigger.addEventListener("click", (event) => {
  const menu = menuFor(buttonTrigger);
  if (!menu) return;
  if(!('source' in ToggleEvent.prototype)){
    menu.style.setProperty('position-area', 'block-end span-inline-start')
  }
  // ...
});
```

{{ FEATURE_FALLBACKS("focusgroup") }}