// Web app manifest: used by Safari "Add to Dock" (Mac) and "Add to Home Screen" (iPhone).
export default function manifest() {
  return {
    name: "HQ",
    short_name: "HQ",
    description: "Tasks, sprints and calendar on top of GitHub Projects",
    start_url: "/today",
    display: "standalone",
    background_color: "#eef2f0",
    theme_color: "#15201c",
    icons: [
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
