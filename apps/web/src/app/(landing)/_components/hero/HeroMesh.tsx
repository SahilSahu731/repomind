/** Three blurred colour fields drifting behind the hero; they fade out as you scroll away. */
export function HeroMesh() {
  return (
    <div className="lx-mesh" aria-hidden="true">
      <span className="lx-mesh-blob is-1" />
      <span className="lx-mesh-blob is-2" />
      <span className="lx-mesh-blob is-3" />
    </div>
  );
}
