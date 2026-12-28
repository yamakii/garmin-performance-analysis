/**
 * The two spellings Garmin gives one place. It writes "戸田市" on some days
 * and "Toda City" on others, so a search has to know they are the same (#1922).
 *
 * All cities and wards of Tokyo, Saitama, Chiba and Kanagawa. A place that is
 * not here is still found by the spelling it was recorded with.
 */

export const CITIES = `
八王子 Hachioji, 立川 Tachikawa, 武蔵野 Musashino, 三鷹 Mitaka, 青梅 Ome,
府中 Fuchu, 昭島 Akishima, 調布 Chofu, 町田 Machida, 小金井 Koganei,
小平 Kodaira, 日野 Hino, 東村山 Higashimurayama, 国分寺 Kokubunji,
国立 Kunitachi, 福生 Fussa, 狛江 Komae, 東大和 Higashiyamato, 清瀬 Kiyose,
東久留米 Higashikurume, 武蔵村山 Musashimurayama, 多摩 Tama, 稲城 Inagi,
羽村 Hamura, あきる野 Akiruno, 西東京 Nishitokyo,
さいたま Saitama, 川越 Kawagoe, 熊谷 Kumagaya, 川口 Kawaguchi, 行田 Gyoda,
秩父 Chichibu, 所沢 Tokorozawa, 飯能 Hanno, 加須 Kazo, 本庄 Honjo,
東松山 Higashimatsuyama, 春日部 Kasukabe, 狭山 Sayama, 羽生 Hanyu,
鴻巣 Konosu, 深谷 Fukaya, 上尾 Ageo, 草加 Soka, 越谷 Koshigaya, 蕨 Warabi,
戸田 Toda, 入間 Iruma, 朝霞 Asaka, 志木 Shiki, 和光 Wako, 新座 Niiza,
桶川 Okegawa, 久喜 Kuki, 北本 Kitamoto, 八潮 Yashio, 富士見 Fujimi,
三郷 Misato, 蓮田 Hasuda, 坂戸 Sakado, 幸手 Satte, 鶴ヶ島 Tsurugashima,
日高 Hidaka, 吉川 Yoshikawa, ふじみ野 Fujimino, 白岡 Shiraoka,
千葉 Chiba, 銚子 Choshi, 市川 Ichikawa, 船橋 Funabashi, 館山 Tateyama,
木更津 Kisarazu, 松戸 Matsudo, 野田 Noda, 茂原 Mobara, 成田 Narita,
佐倉 Sakura, 東金 Togane, 旭 Asahi, 習志野 Narashino, 柏 Kashiwa,
勝浦 Katsuura, 市原 Ichihara, 流山 Nagareyama, 八千代 Yachiyo, 我孫子 Abiko,
鴨川 Kamogawa, 鎌ケ谷 Kamagaya, 君津 Kimitsu, 富津 Futtsu, 浦安 Urayasu,
四街道 Yotsukaido, 袖ケ浦 Sodegaura, 八街 Yachimata, 印西 Inzai, 白井 Shiroi,
富里 Tomisato, 南房総 Minamiboso, 匝瑳 Sosa, 香取 Katori, 山武 Sammu,
いすみ Isumi, 大網白里 Oamishirasato,
横浜 Yokohama, 川崎 Kawasaki, 相模原 Sagamihara, 横須賀 Yokosuka,
平塚 Hiratsuka, 鎌倉 Kamakura, 藤沢 Fujisawa, 小田原 Odawara,
茅ヶ崎 Chigasaki, 逗子 Zushi, 三浦 Miura, 秦野 Hadano, 厚木 Atsugi,
大和 Yamato, 伊勢原 Isehara, 海老名 Ebina, 座間 Zama, 南足柄 Minamiashigara,
綾瀬 Ayase`;

/** A ward several cities have ("北区") is listed once. */
export const WARDS = `
千代田 Chiyoda, 中央 Chuo, 港 Minato, 新宿 Shinjuku, 文京 Bunkyo, 台東 Taito,
墨田 Sumida, 江東 Koto, 品川 Shinagawa, 目黒 Meguro, 大田 Ota,
世田谷 Setagaya, 渋谷 Shibuya, 中野 Nakano, 杉並 Suginami, 豊島 Toshima,
北 Kita, 荒川 Arakawa, 板橋 Itabashi, 練馬 Nerima, 足立 Adachi,
葛飾 Katsushika, 江戸川 Edogawa,
西 Nishi, 大宮 Omiya, 見沼 Minuma, 桜 Sakura, 浦和 Urawa, 南 Minami,
緑 Midori, 岩槻 Iwatsuki,
花見川 Hanamigawa, 稲毛 Inage, 若葉 Wakaba, 美浜 Mihama,
鶴見 Tsurumi, 神奈川 Kanagawa, 中 Naka, 保土ケ谷 Hodogaya, 磯子 Isogo,
金沢 Kanazawa, 港北 Kohoku, 戸塚 Totsuka, 港南 Konan, 旭 Asahi, 瀬谷 Seya,
栄 Sakae, 泉 Izumi, 青葉 Aoba, 都筑 Tsuzuki,
川崎 Kawasaki, 幸 Saiwai, 中原 Nakahara, 高津 Takatsu, 多摩 Tama,
宮前 Miyamae, 麻生 Asao`;

/** ["戸田市", "Toda City"] of every place in a list. */
export function placePairs(
  list: string,
  japanese: string,
  roman: string,
): [string, string][] {
  return list.split(",").map((entry) => {
    const [name, reading] = entry.trim().split(" ");
    return [name + japanese, `${reading} ${roman}`];
  });
}

const OTHER_SPELLING = new Map(
  [...placePairs(CITIES, "市", "City"), ...placePairs(WARDS, "区", "Ward")].flatMap(
    ([japanese, roman]): [string, string][] => [
      [japanese, roman],
      [roman, japanese],
    ],
  ),
);

/** "Toda City" for "戸田市" and the other way round; null when not known. */
export function otherSpelling(place: string | null): string | null {
  return place == null ? null : (OTHER_SPELLING.get(place) ?? null);
}
