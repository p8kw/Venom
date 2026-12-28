// Finds every picture a message shows: uploads, link previews, forwarded messages and components.

const IMAGE_NAME = /\.(?:png|jpe?g|jfif|webp|gif|apng|avif|heic|bmp|tiff?)$/i;
const MAXIMUM_PICTURES = 40;

const isPicture = ({ contentType, name, width }) => {
  if (/^(?:video|audio)\//.test(contentType ?? '')) return false;
  return Boolean(contentType?.startsWith('image/')) || IMAGE_NAME.test(name ?? '') || Boolean(width);
};

function fromAttachments(attachments) {
  return [...attachments.values()].filter(isPicture).map(({ id, url, proxyURL, size, width, height }) =>
    ({ key: id, url, proxyUrl: proxyURL, size, width, height }));
}

/** Previews are only loaded through Discord's proxy. The linked website is never contacted. */
function fromProxy(media) {
  const proxyUrl = media?.proxyURL ?? media?.proxy_url;
  if (!proxyUrl) return [];
  return [{ key: media.url ?? proxyUrl, url: proxyUrl, proxyUrl, size: 0, width: media.width ?? null, height: media.height ?? null }];
}

function fromEmbeds(embeds) {
  return embeds.flatMap(({ image, thumbnail }) => [...fromProxy(image), ...fromProxy(thumbnail)]);
}

function fromComponents(components) {
  return components.flatMap(({ media, items, accessory, components: children }) => [
    ...fromProxy(media?.data),
    ...(items ?? []).flatMap(item => fromProxy(item.media?.data)),
    ...fromComponents(accessory ? [accessory] : []),
    ...fromComponents(children ?? [])
  ]);
}

/** Returns [{ key, url, proxyUrl, size, width, height }] without duplicates. */
export function collectPictures(message) {
  const parts = [message, ...(message.messageSnapshots?.values() ?? [])];
  const pictures = new Map();
  for (const { attachments, embeds, components } of parts) {
    const found = [
      ...fromAttachments(attachments ?? new Map()),
      ...fromEmbeds(embeds ?? []),
      ...fromComponents(components ?? [])
    ];
    for (const picture of found) if (!pictures.has(picture.key)) pictures.set(picture.key, picture);
  }
  return [...pictures.values()].slice(0, MAXIMUM_PICTURES);
}
