# Guided Video Studio

The existing `/video-studio` now leads through four stages:

1. Source and explicitly selected product photos.
2. Presenter clip, voice and optional pronunciation guide, with playback and review.
3. Editable scene previews and canonical captions.
4. Business, media, audio and cost review before a deliberate local MP4 export.

Each business has a separate in-memory editor while the page is open. Switching businesses pauses media in the inactive editor. Reloading clears unsaved edits and local uploads. This change does not add server-side draft persistence.

Only selected product/reference images are used in the local scene plan. Selecting another product clears its predecessor's photo selection. Scene-image and caption edits retain narration. A voice, delivery or pronunciation change clears the old narration; a presenter change requires a fresh presenter/audio review while retaining reusable scene and voice data. No generation begins merely by navigating a stage or switching businesses. A synchronous pending guard prevents overlapping generation/export actions.

## Speech and captions

Pronunciation rules use `written name = spoken alias`, one per line. For example:

```text
flamenco = flah-MENG-koh
Flamenco.to = flah-MENG-koh dot tee oh
```

The API applies these rules to the **actual TTS input only**. The normal script and scene captions stay unchanged. Longer rules match first; a domain rule also consumes a spelled suffix such as `Flamenco dot T O` or `Flamenco dot tee oh`, avoiding repeated domain words. Rules are applied in one pass and validated before charging.

The studio reuses existing saved/uploaded presenter videos. A separate voiceover does **not** create lip sync: existing rendering uses a still opening portrait with separate narration. A visibly talking introduction requires a source clip whose original audio already matches its mouth movements. This change adds no talking-avatar provider, new avatar catalog, or synthetic lip-sync claim.

## Costs and delivery

The existing costs remain unchanged: AI script 3 credits, narration 4 credits, and local MP4 export 0 credits. Presenter generation remains in the existing creation flow and displays its own cost there. Exports become ready only after the browser returns a verified MP4. New drafts and exports are not automatically published.

Billing, trials, Stripe, social-account settings and provider credentials are unchanged.
