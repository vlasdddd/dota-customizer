/** Weather enum used by Dota's installed items_game and the matching rain_fx resources in pak01. */
export const WEATHER_PARTICLES: Readonly<Record<number, string>> = {
  1: 'particles/rain_fx/econ_snow.vpcf',
  2: 'particles/rain_fx/econ_rain.vpcf',
  3: 'particles/rain_fx/econ_moonlight.vpcf',
  4: 'particles/rain_fx/econ_weather_pestilence.vpcf',
  5: 'particles/rain_fx/econ_weather_harvest.vpcf',
  6: 'particles/rain_fx/econ_weather_sirocco.vpcf',
  7: 'particles/rain_fx/econ_weather_spring.vpcf',
  8: 'particles/rain_fx/econ_weather_ash.vpcf',
  9: 'particles/rain_fx/econ_weather_aurora.vpcf'
}

export const WEATHER_TYPE_BY_PARTICLE = new Map(
  Object.entries(WEATHER_PARTICLES).map(([type, particle]) => [particle, Number(type)])
)
