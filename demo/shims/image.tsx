/** The invented team has no photos, so this only has to exist. */
export default function Image({ src, alt }: { src: string; alt: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} />;
}
