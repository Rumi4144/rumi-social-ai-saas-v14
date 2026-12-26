export function presenterCost(duration:5|10|15, portrait:boolean){return 280+(duration-5)*48+(portrait?16:0);}
export const PRESENTER_LOOKS = {
 woman:"A fictional adult woman, friendly music-store presenter, waist-up, clear unobstructed face, warm neutral showroom, natural lighting, no product, no text, no famous-person likeness.",
 man:"A fictional adult man, friendly music-store presenter, waist-up, clear unobstructed face, warm neutral showroom, natural lighting, no product, no text, no famous-person likeness.",
 neutral:"A fictional adult presenter with an androgynous appearance, approachable, waist-up, clear unobstructed face, neutral showroom, natural lighting, no product, no text, no famous-person likeness."
};
export const PRESENTER_DELIVERIES = {
 natural:"Natural conversational English, warm and clear.",
 spanish:"English with a light Spanish accent, warm and clear.",
 relaxed:"Relaxed conversational English, friendly and clear.",
 british:"British English accent, warm and clear.",
 australian:"Australian English accent, warm and clear.",
 french:"English with a light French accent, warm and clear.",
 persian:"Speak English with a natural, gentle Persian (Iranian/Farsi-influenced) accent, warm conversational delivery and clear pronunciation. Keep the accent subtle and authentic, without exaggeration or stereotypes. Speak the supplied English script without translating it into Persian.",
 cowboy:"English with a warm Southern American country accent, a gentle drawl and friendly conversational delivery. Keep it natural and clear, without exaggeration.",
 newyork:"English with a natural New York City accent, friendly conversational delivery and clear pronunciation. Keep it subtle, without exaggerated stereotypes."
};
function presenterVoice(script:string,delivery:keyof typeof PRESENTER_DELIVERIES){return `Voice direction (instructions only; do not say these words): ${PRESENTER_DELIVERIES[delivery]} Keep every word easy to understand. Speak only this script, exactly as written: ${JSON.stringify(script)} No invented testimonials, credentials, performance claims, prices or discounts. No on-screen text or logos.`;}
export function presenterConcept(script:string,delivery:keyof typeof PRESENTER_DELIVERIES="natural"){return `A friendly presenter introduces the exact product from the product reference image. Keep its shape, colors, proportions, visible hardware and markings faithful. Present beside it or hold it gently; do not invent a different product. ${presenterVoice(script,delivery)} Do not simulate the sound of an instrument.`;}
export function presenterMultiShotConcept(script:string,delivery:keyof typeof PRESENTER_DELIVERIES="natural",duration:5|10|15=15){
 const shots=duration===5
  ? ["Open on a medium shot of the presenter beside the full guitar, then cut to one clear close detail, then return to the presenter and guitar."]
  : duration===10
   ? ["Shot 1 (opening): medium view of the presenter beside the full guitar, making a natural welcoming gesture.","Shot 2: clean close-up of the guitar body, rosette and top wood; presenter points gently toward a real visible feature without covering it.","Shot 3: angled view moving along the fretboard toward the headstock, keeping the actual instrument unchanged.","Shot 4 (ending): return to presenter beside the full guitar for a natural closing gesture."]
   : ["Shot 1 (opening): medium hero shot of the presenter beside the full guitar; presenter turns toward it and gestures naturally.","Shot 2: close-up of the guitar body and soundhole/rosette; presenter’s hand enters frame to point gently at a visible detail.","Shot 3: side angle showing body depth and finish, with the presenter carefully holding or steadying the guitar by its neck/body.","Shot 4: close tracking view along the fretboard to the headstock, showing the real strings, frets and tuners.","Shot 5: return to a wider view; presenter lightly demonstrates one safe interaction such as holding the guitar or indicating the strings, without changing tuning or playing unless the script explicitly asks."];
 return `Create one finished vertical product-presenter video with deliberate edited cuts between several distinct camera views, not one static shot. Use the supplied presenter reference consistently in every shot and use the exact same physical product from the product reference image throughout. Preserve the guitar model, body outline, scale, finish, wood color/grain, rosette, bridge, strings, fret count, headstock and visible hardware exactly; do not morph, duplicate, redesign, or replace it. Keep the presenter’s face, clothes and identity consistent. Show believable, gentle presenter-to-guitar interactions; hands must not pass through or deform the instrument. Product detail close-ups should be sharp, well lit and faithful to the reference. Warm premium music-store lighting, polished but natural camera movement, coherent spatial continuity, clean cuts, no montage flashes. Shot sequence:\n${shots.join("\n")}\nKeep the video natural and ensure each shot has a clear view of the guitar. ${presenterVoice(script,delivery)} Do not simulate guitar audio, strumming or playing; no added text, captions, watermarks or invented product details.`;
}
