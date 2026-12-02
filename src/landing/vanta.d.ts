declare module "vanta/dist/vanta.net.min" {
  interface VantaEffect {
    destroy(): void;
  }
  const effect: (options: Record<string, unknown>) => VantaEffect;
  export default effect;
}

// three is used only opaquely (handed to Vanta), so a loose declaration avoids
// pulling in the full @types/three.
declare module "three";
