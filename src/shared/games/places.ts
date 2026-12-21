/** Places with a page on Wikipedia, which also has the photo. */
export interface Landmark { name: string; page: string; lat: number; lon: number }
export const PLACES: Landmark[] = `Badshahi Mosque, Lahore|Badshahi_Mosque|31.588|74.31
Faisal Mosque, Islamabad|Faisal_Mosque|33.73|73.038
K2, Pakistan and China|K2|35.881|76.514
Great Wall of China|Great_Wall_of_China|40.43|116.57
Forbidden City, Beijing|Forbidden_City|39.916|116.397
Terracotta Army, Xi'an|Terracotta_Army|34.384|109.278
Oriental Pearl Tower, Shanghai|Oriental_Pearl_Tower|31.24|121.5
Shaolin Monastery, Henan|Shaolin_Monastery|34.506|112.935
Taj Mahal, Agra|Taj_Mahal|27.175|78.042
Mount Everest|Mount_Everest|27.988|86.925
Mount Fuji, Japan|Mount_Fuji|35.361|138.727
Itsukushima Shrine, Japan|Itsukushima_Shrine|34.296|132.32
Angkor Wat, Cambodia|Angkor_Wat|13.413|103.867
Borobudur, Java|Borobudur|-7.608|110.204
Marina Bay Sands, Singapore|Marina_Bay_Sands|1.284|103.861
Batu Caves, Malaysia|Batu_Caves|3.237|101.684
Burj Khalifa, Dubai|Burj_Khalifa|25.197|55.274
Petra, Jordan|Petra|30.329|35.444
Hagia Sophia, Istanbul|Hagia_Sophia|41.008|28.98
Pyramids of Giza, Egypt|Giza_pyramid_complex|29.976|31.132
Table Mountain, Cape Town|Table_Mountain|-33.957|18.403
Victoria Falls|Victoria_Falls|-17.924|25.857
Mount Kilimanjaro, Tanzania|Mount_Kilimanjaro|-3.076|37.353
Great Mosque of Djenné, Mali|Great_Mosque_of_Djenné|13.905|-4.555
Arc de Triomphe, Paris|Arc_de_Triomphe|48.874|2.295
Big Ben, London|Big_Ben|51.501|-0.125
Stonehenge, England|Stonehenge|51.179|-1.826
Colosseum, Rome|Colosseum|41.89|12.492
Leaning Tower of Pisa|Leaning_Tower_of_Pisa|43.723|10.397
Alhambra, Granada|Alhambra|37.177|-3.59
Sagrada Família, Barcelona|Sagrada_Família|41.404|2.174
Acropolis of Athens|Acropolis_of_Athens|37.972|23.726
Neuschwanstein Castle, Germany|Neuschwanstein_Castle|47.558|10.75
Matterhorn, Switzerland|Matterhorn|45.976|7.658
Saint Basil's Cathedral, Moscow|Saint_Basil's_Cathedral|55.753|37.623
Statue of Liberty, New York|Statue_of_Liberty|40.689|-74.045
Golden Gate Bridge, San Francisco|Golden_Gate_Bridge|37.82|-122.478
Grand Canyon, Arizona|Grand_Canyon|36.1|-112.1
Mount Rushmore, South Dakota|Mount_Rushmore|43.879|-103.459
Niagara Falls|Niagara_Falls|43.08|-79.071
Château Frontenac, Quebec City|Château_Frontenac|46.812|-71.205
Chichen Itza, Mexico|Chichen_Itza|20.683|-88.569
Machu Picchu, Peru|Machu_Picchu|-13.163|-72.545
Christ the Redeemer, Rio de Janeiro|Christ_the_Redeemer_(statue)|-22.952|-43.211
Iguazu Falls|Iguazu_Falls|-25.695|-54.437
Moai, Easter Island|Moai|-27.122|-109.289
Sydney Opera House|Sydney_Opera_House|-33.857|151.215
Uluru, Australia|Uluru|-25.345|131.036
Milford Sound, New Zealand|Milford_Sound|-44.641|167.897
Hallgrímskirkja, Reykjavík|Hallgrímskirkja|64.142|-21.927`.split("\n").map(line => {
  const [name, page, lat, lon] = line.split("|");
  return { name, page, lat: Number(lat), lon: Number(lon) };
});
