/** The images and videos in Markdown: they open in the app's viewer, copy and save, and a video also plays in place. */
import type { VideoRef, ViewRef, ViewStyle } from "nsh";
import { effect, Image, openUrl, signal, Text, untracked, Video, View } from "nsh";
import type { TextViewDocument, TextViewImage } from "nsh/base";
import { L } from "../state/i18n";
import { loadable, mediaOf } from "../state/markdown-media";
import { pictureFor } from "../state/signature";
import { Icon } from "./icons";
import { type MediaItem, MediaMenu, openMedia, viewerOpen } from "./media-viewer";
import { alpha, colors, isDark, radius } from "./theme";
import { corner } from "./tokens";

/** Opens the viewer on `src`, to page through every image and video of `doc`. */
function openIn(doc: TextViewDocument, src: string, from?: ViewRef, at?: number) {
  const items: MediaItem[] = mediaOf(doc).map((m) => (m.src === src && at ? { ...m, at } : m));
  const start = items.findIndex((m) => m.src === src);
  void (start < 0 ? openMedia([{ src }], 0, from) : openMedia(items, start, from));
}

/** An image of the document: as wide as it asks to be or is, at most the text's width. In a link (`linked`) a press is the link's.
 *  `ink`: on the owner's bubble, which is light where the app is dark. */
export function MarkdownImage(props: { image: TextViewImage; linked?: boolean; ink?: boolean; doc: () => TextViewDocument }) {
  let box: ViewRef | undefined;
  const natural = signal<{ width: number; height: number } | null>(null);
  const shown = () => pictureFor(props.image.src, isDark() !== !!props.ink);
  const failed = signal("");
  // a source no image loads from shows its alt text, as one that failed does
  const gone = () => !loadable(props.image.src) || failed() === shown();
  effect(() => {
    const src = props.image.src;
    if (!untracked(gone)) void Image.getSize(src).then((s) => natural.set({ width: s.width, height: s.height }), () => {}); // `onError` says that it failed
  });
  const ratio = () => {
    const { width: w, height: h } = props.image;
    if (typeof w === "number" && typeof h === "number" && h > 0) return w / h;
    const n = natural();
    return n && n.width && n.height ? n.width / n.height : 1;
  };
  const width = (): ViewStyle["width"] => {
    const { width: w, height: h } = props.image;
    return w ?? (typeof h === "number" ? h * ratio() : natural()?.width ?? 0);
  };
  /** An icon in a line of text, like the one of Zeno's signature: in the middle of the line, and not rounded into a dot. */
  const icon = () => typeof props.image.height === "number" && props.image.height <= 24;
  const zoom = () => openIn(props.doc(), props.image.src, box);
  const picture = () => (
    <Image src={shown()} accessibilityLabel={props.linked ? props.image.alt ?? "" : "" /* the button around it says it */} onLoad={({ size }) => natural.set({ width: size.width, height: size.height })} onError={() => failed.set(shown())} style={{ width: "100%", aspectRatio: ratio(), borderRadius: icon() ? 0 : corner.badge, objectFit: "contain" }} />
  );
  return (
    <If when={!gone()} else={<Text style={{ color: colors.muted }}>{props.image.alt ?? ""}</Text>}>
      <View ref={(r: ViewRef) => { box = r; }} style={{ width: width(), maxWidth: "100%", ...(icon() ? { verticalAlign: "middle" } : {}) }}>
        <MediaMenu src={props.image.src} onZoom={props.linked ? undefined : zoom}>
          <If when={!props.linked} else={picture()}>
            <View testID="markdown-image" role="button" accessibilityLabel={props.image.alt || L("View full size", "查看大图")} onPress={zoom} style={{ cursor: "zoom-in" }}>
              {picture()}
            </View>
          </If>
        </MediaMenu>
      </View>
    </If>
  );
}

/** A video of the document: its first frame with a play badge, playing in place with the system's controls, or full size in the viewer. */
export function MarkdownVideo(props: { src: string; doc: () => TextViewDocument; /** In a line of text or a table cell. */ inline?: boolean }) {
  let box: ViewRef | undefined;
  let video: VideoRef | undefined;
  let at = 0;
  const ratio = signal(16 / 9);
  const started = signal(false);
  const gone = signal(false);
  // GitHub's link leads to one that expires after five minutes: a player that fails later is made again, once, for a new one
  const player = signal(0);
  const fail = () => { if (player() === 0) player.set(1); else gone.set(true); };
  const zoom = () => {
    openIn(props.doc(), props.src, box, at);
  };
  // one player at a time: the one in the text goes back to its still
  effect(() => {
    if (!viewerOpen() || !untracked(started)) return;
    started.set(false);
    // macOS shows the still black until a seek to another time draws a frame
    video?.seek(at + 0.05);
  });
  const width = () => Math.min(props.inline ? 280 : 640, 420 * ratio());
  return (
    <If when={!gone()} else={<Text testID="markdown-video-link" onPress={() => void openUrl(props.src).catch(() => {})} style={{ color: colors.accent, cursor: "pointer" }}>{props.src}</Text>}>
      <View ref={(r: ViewRef) => { box = r; }} testID="markdown-video" style={{ width: width(), maxWidth: "100%", aspectRatio: ratio(), borderRadius: radius.inset, overflow: "hidden", backgroundColor: "#000000" }}>
        <MediaMenu src={props.src} video onZoom={zoom}>
          <View style={{ width: "100%", height: "100%" }}>
            <Each of={[player()]}>
              {() => (
                <Video
                  ref={(r: VideoRef) => { video = r; }}
                  src={props.src}
                  paused={!started()}
                  muted={!started()}
                  controls={started()}
                  onLoad={({ size }) => { if (size.width && size.height) ratio.set(size.width / size.height); if (at) video?.seek(at); }}
                  onProgress={(e) => { at = e.currentTime; }}
                  onEnd={() => { at = 0; started.set(false); video?.seek(0); }}
                  onError={fail}
                  style={{ width: "100%", height: "100%", objectFit: "contain", backgroundColor: "#000000", pointerEvents: started() ? "auto" : "none" }}
                />
              )}
            </Each>
            <If when={!started()}>
              <View testID="markdown-video-play" role="button" accessibilityLabel={L("Play video", "播放视频")} onPress={() => started.set(true)} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <View style={{ width: 48, height: 48, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: alpha("#000000", 0.55) }}>
                  <Icon name="play" size={22} tint="#ffffff" />
                </View>
              </View>
            </If>
          </View>
        </MediaMenu>
        <View
          testID="markdown-video-zoom"
          role="button"
          accessibilityLabel={L("Play full size", "放大播放")}
          onPress={zoom}
          hoverStyle={{ backgroundColor: alpha("#000000", 0.7) }}
          style={{ position: "absolute", top: 8, right: 8, width: 30, height: 30, borderRadius: corner.round, alignItems: "center", justifyContent: "center", backgroundColor: alpha("#000000", 0.5), cursor: "pointer" }}
        >
          <Icon name="maximize" size={14} tint="#ffffff" />
        </View>
      </View>
    </If>
  );
}
