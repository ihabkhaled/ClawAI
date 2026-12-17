/*
 * An oEmbed answer: https://www.youtube.com/oembed?url=...&format=json -> 200 (a video, with an html iframe that must never be kept).
 * Recorded from this PC on 2026-12-17 (one public GET each, no sign-in, no key), cut to the fields the readers use and
 * to short texts. Nothing secret or private; the authors are public handles of public posts.
 */
/** The oEmbed JSON body of one public video. */
export const OEMBED_YOUTUBE_LIVE =
  '{"title":"Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)","author_name":"Rick Astley","author_url":"https://www.youtube.com/@RickAstleyYT","type":"video","height":113,"width":200,"version":"1.0","provider_name":"YouTube","provider_url":"https://www.youtube.com/","thumbnail_height":360,"thumbnail_width":480,"thumbnail_url":"https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg","html":"<iframe width=\\"200\\" height=\\"113\\" src=\\"https://www.youtube.com/embed/dQw4w9WgXcQ?feature=oembed\\" frameborder=\\"0\\" allow=\\"accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share\\" referrerpolicy=\\"strict-origin-when-cross-origin\\" allowfullscreen title=\\"Rick Astley - Never Gonna Give You Up (Official Video) (4K Remaster)\\"></iframe>"}';
