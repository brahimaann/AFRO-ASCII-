declare module 'fastnoise-lite' {
  export default class FastNoiseLite {
    static NoiseType: Record<'OpenSimplex2' | 'OpenSimplex2S' | 'Cellular' | 'Perlin' | 'ValueCubic' | 'Value', string>;
    static FractalType: Record<'None' | 'FBm' | 'Ridged' | 'PingPong' | 'DomainWarpProgressive' | 'DomainWarpIndependent', string>;
    constructor(seed?: number);
    SetSeed(seed: number): void;
    SetFrequency(frequency: number): void;
    SetNoiseType(type: string): void;
    SetFractalType(type: string): void;
    SetFractalOctaves(octaves: number): void;
    SetFractalLacunarity(lacunarity: number): void;
    SetFractalGain(gain: number): void;
    GetNoise(x: number, y: number, z?: number): number;
  }
}
