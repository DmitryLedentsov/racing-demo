// Water/air dielectric. Shared tuning for GLSL and TSL output passes.
// This is screen-space lensing, not a second render or a ray-traced reflection.
// B in the normal atlas represents the optical size of each bead.
export const WATER_IOR=1.333;
export const WATER_F0=((WATER_IOR-1)/(WATER_IOR+1))**2;
export const LENS_BEND=.063,LENS_REFLECT=.48,LENS_ENV_MIX=.72,LENS_BLUR=.0013;
