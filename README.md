# Glint: photo and GIF studio

A simple photo editor and GIF maker that runs in the browser. It's one file with nothing to install, and photos are never uploaded because everything happens on your own device.

## Features
- **Combine photos**: put 2 or more photos together side by side, top and bottom, in grids, photo-in-photo or blended, with spacing, rounded corners and any background. Every photo stays its own editable layer
- **Projects and autosave**: everything saves by itself in your browser and reopens where you left off. Keep many projects, copy or delete them, and download an editable project file (`.glint.zip`) to continue on another device or share with a friend
- **Per-layer editing**: every image layer has its own brightness, contrast, saturation, warmth, hue, shadows and blur, and every layer can use any of the 21 animation effects
- **Video editor** (Video mode): timeline with video and photo clips, text with animations, music, voiceover and built-in sound effects and beats. Trim, split, reorder, speed, volume, fades and looks. Exports MP4 (or WebM) in 720p or 1080p
- **Layers, like Canva**: text, stickers, shapes and images on top of your photo. Drag to move, corners to resize, round handle to rotate, with center snapping, opacity, shadow, reordering, hide/show and duplicate
- **Blank designs**: Instagram post, story, YouTube thumbnail, poster and more
- **Cut tools**: lasso cut or copy any area into its own layer, lift the subject to a layer (text-behind-subject effect), remove an image layer's background
- **Many photos at once**: open several photos, switch between them in the strip, apply one photo's edits to all, remove all backgrounds in one go, and save them all as a zip
- **Adjust**: brightness, contrast, shadows, highlights, sharpen, saturation, hue, warmth, sepia, fade, vignette, grain, blur, pixelate, invert
- **Looks**: 16 one-tap filters
- **Cutout**: AI background removal, one-click removal of plain backgrounds, magic wand, eraser and restore brushes, and a new background (color, gradient or photo)
- **Text**: meme-style captions with 6 fonts, outline and shadow
- **Crop**: aspect presets, straighten (tilt), space around the photo, fill empty areas with any color or transparency, rotate, flip, resize
- **Color picker** everywhere: transparent, a grid of preset colors, any custom color, or pick from screen
- **GIF**: animate a photo (17 effects) with each layer getting its own animation (spin, pop in, bounce, blink, color cycle and more) or moving together with the photo, any background color or transparent, turn photos into a slideshow GIF, turn video into a GIF, boomerang, transparent GIFs
- **Save** as PNG, JPG, WebP or GIF, with undo/redo, drag-and-drop and paste

## Code layout
- `index.html`: page layout and styles
- `js/photo.js`: photo editor, layers, cutout and GIF maker
- `js/video.js`: video and sound editor
- `js/projects.js`: autosave, projects library and project files

Modules talk to each other only through `window.Glint`.

## Run it
Open `index.html` in a browser, or put it on any static web host (GitHub Pages, Netlify, Cloudflare Pages, Vercel and so on).

The first time someone uses the AI background remover, it downloads its model (about 40 MB) from the internet.
