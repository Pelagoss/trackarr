/**
 * Words of the generated description, per language. Not in i18n/locales: the
 * CLI renders descriptions too, without the app's i18n. Typed so every
 * language has every key.
 */

export const DESCRIPTION_LANGUAGES = ['en', 'fr', 'es', 'de', 'it', 'zh', 'ja', 'ru', 'ar'] as const;
export type DescriptionLanguage = (typeof DESCRIPTION_LANGUAGES)[number];

export interface DescriptionLabels {
  release: string;
  source: string;
  group: string;
  season: string;
  episode: string;
  video: string;
  audio: string;
  subtitles: string;
  general: string;
  container: string;
  duration: string;
  size: string;
  bitrate: string;
  bits: string;
  forced: string;
  screenshots: string;
  files: string;
  notes: string;
  hours: string;
  minutes: string;
  languages: string;
  originalTitle: string;
  releaseDate: string;
  genres: string;
  country: string;
  rating: string;
  director: string;
  creator: string;
  cast: string;
  synopsis: string;
  seasons: string;
  episodes: string;
  trailer: string;
  information: string;
  units: [string, string, string, string, string];
}

const EN_UNITS: DescriptionLabels['units'] = ['B', 'KB', 'MB', 'GB', 'TB'];

export const DESCRIPTION_LABELS: Record<DescriptionLanguage, DescriptionLabels> = {
  en: {
    languages: 'Languages', originalTitle: 'Original title', releaseDate: 'Release date', genres: 'Genres', country: 'Country',
    rating: 'Rating', director: 'Directed by', creator: 'Created by', cast: 'Cast', synopsis: 'Synopsis',
    seasons: 'Seasons', episodes: 'Episodes', trailer: 'Trailer', information: 'Information',
    release: 'Release', source: 'Source', group: 'Group', season: 'Season', episode: 'Episode',
    video: 'Video', audio: 'Audio', subtitles: 'Subtitles', general: 'General',
    container: 'Container', duration: 'Duration', size: 'Size', bitrate: 'Bitrate', bits: 'bits',
    forced: 'forced', screenshots: 'Screenshots', files: 'Files', notes: 'Notes',
    hours: 'h', minutes: 'min', units: EN_UNITS,
  },
  fr: {
    languages: 'Langues', originalTitle: 'Titre original', releaseDate: 'Date de sortie', genres: 'Genres', country: 'Pays',
    rating: 'Note', director: 'Réalisation', creator: 'Création', cast: 'Distribution', synopsis: 'Synopsis',
    seasons: 'Saisons', episodes: 'Épisodes', trailer: 'Bande-annonce', information: 'Informations',
    release: 'Release', source: 'Source', group: 'Team', season: 'Saison', episode: 'Épisode',
    video: 'Vidéo', audio: 'Audio', subtitles: 'Sous-titres', general: 'Général',
    container: 'Conteneur', duration: 'Durée', size: 'Taille', bitrate: 'Débit', bits: 'bits',
    forced: 'forcés', screenshots: 'Captures', files: 'Fichiers', notes: 'Notes',
    hours: 'h', minutes: 'min', units: ['o', 'Ko', 'Mo', 'Go', 'To'],
  },
  es: {
    languages: 'Idiomas', originalTitle: 'Título original', releaseDate: 'Fecha de estreno', genres: 'Géneros', country: 'País',
    rating: 'Puntuación', director: 'Dirección', creator: 'Creación', cast: 'Reparto', synopsis: 'Sinopsis',
    seasons: 'Temporadas', episodes: 'Episodios', trailer: 'Tráiler', information: 'Información',
    release: 'Release', source: 'Fuente', group: 'Grupo', season: 'Temporada', episode: 'Episodio',
    video: 'Vídeo', audio: 'Audio', subtitles: 'Subtítulos', general: 'General',
    container: 'Contenedor', duration: 'Duración', size: 'Tamaño', bitrate: 'Tasa de bits', bits: 'bits',
    forced: 'forzados', screenshots: 'Capturas', files: 'Archivos', notes: 'Notas',
    hours: 'h', minutes: 'min', units: EN_UNITS,
  },
  de: {
    languages: 'Sprachen', originalTitle: 'Originaltitel', releaseDate: 'Erscheinungsdatum', genres: 'Genres', country: 'Land',
    rating: 'Bewertung', director: 'Regie', creator: 'Idee', cast: 'Besetzung', synopsis: 'Handlung',
    seasons: 'Staffeln', episodes: 'Folgen', trailer: 'Trailer', information: 'Informationen',
    release: 'Release', source: 'Quelle', group: 'Gruppe', season: 'Staffel', episode: 'Folge',
    video: 'Video', audio: 'Audio', subtitles: 'Untertitel', general: 'Allgemein',
    container: 'Container', duration: 'Laufzeit', size: 'Größe', bitrate: 'Bitrate', bits: 'Bit',
    forced: 'erzwungen', screenshots: 'Screenshots', files: 'Dateien', notes: 'Hinweise',
    hours: 'Std.', minutes: 'Min.', units: EN_UNITS,
  },
  it: {
    languages: 'Lingue', originalTitle: 'Titolo originale', releaseDate: 'Data di uscita', genres: 'Generi', country: 'Paese',
    rating: 'Valutazione', director: 'Regia', creator: 'Ideazione', cast: 'Cast', synopsis: 'Trama',
    seasons: 'Stagioni', episodes: 'Episodi', trailer: 'Trailer', information: 'Informazioni',
    release: 'Release', source: 'Sorgente', group: 'Gruppo', season: 'Stagione', episode: 'Episodio',
    video: 'Video', audio: 'Audio', subtitles: 'Sottotitoli', general: 'Generale',
    container: 'Contenitore', duration: 'Durata', size: 'Dimensione', bitrate: 'Bitrate', bits: 'bit',
    forced: 'forzati', screenshots: 'Screenshot', files: 'File', notes: 'Note',
    hours: 'h', minutes: 'min', units: EN_UNITS,
  },
  zh: {
    languages: '语言', originalTitle: '原名', releaseDate: '上映日期', genres: '类型', country: '国家/地区',
    rating: '评分', director: '导演', creator: '主创', cast: '演员', synopsis: '剧情简介',
    seasons: '季数', episodes: '集数', trailer: '预告片', information: '信息',
    release: '发布', source: '来源', group: '小组', season: '季', episode: '集',
    video: '视频', audio: '音频', subtitles: '字幕', general: '概要',
    container: '容器', duration: '时长', size: '大小', bitrate: '码率', bits: '位',
    forced: '强制', screenshots: '截图', files: '文件', notes: '备注',
    hours: '小时', minutes: '分钟', units: EN_UNITS,
  },
  ja: {
    languages: '言語', originalTitle: '原題', releaseDate: '公開日', genres: 'ジャンル', country: '製作国',
    rating: '評価', director: '監督', creator: '原案', cast: 'キャスト', synopsis: 'あらすじ',
    seasons: 'シーズン数', episodes: 'エピソード数', trailer: '予告編', information: '作品情報',
    release: 'リリース', source: 'ソース', group: 'グループ', season: 'シーズン', episode: 'エピソード',
    video: '映像', audio: '音声', subtitles: '字幕', general: '概要',
    container: 'コンテナ', duration: '再生時間', size: 'サイズ', bitrate: 'ビットレート', bits: 'ビット',
    forced: '強制', screenshots: 'スクリーンショット', files: 'ファイル', notes: '備考',
    hours: '時間', minutes: '分', units: EN_UNITS,
  },
  ru: {
    languages: 'Языки', originalTitle: 'Оригинальное название', releaseDate: 'Дата выхода', genres: 'Жанры', country: 'Страна',
    rating: 'Рейтинг', director: 'Режиссёр', creator: 'Создатели', cast: 'В ролях', synopsis: 'Описание',
    seasons: 'Сезоны', episodes: 'Серии', trailer: 'Трейлер', information: 'Информация',
    release: 'Релиз', source: 'Источник', group: 'Группа', season: 'Сезон', episode: 'Серия',
    video: 'Видео', audio: 'Аудио', subtitles: 'Субтитры', general: 'Общее',
    container: 'Контейнер', duration: 'Длительность', size: 'Размер', bitrate: 'Битрейт', bits: 'бит',
    forced: 'форсированные', screenshots: 'Скриншоты', files: 'Файлы', notes: 'Примечания',
    hours: 'ч', minutes: 'мин', units: ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'],
  },
  ar: {
    languages: 'اللغات', originalTitle: 'العنوان الأصلي', releaseDate: 'تاريخ الإصدار', genres: 'الأنواع', country: 'البلد',
    rating: 'التقييم', director: 'الإخراج', creator: 'ابتكار', cast: 'طاقم التمثيل', synopsis: 'القصة',
    seasons: 'المواسم', episodes: 'الحلقات', trailer: 'الإعلان', information: 'معلومات العمل',
    release: 'الإصدار', source: 'المصدر', group: 'الفريق', season: 'الموسم', episode: 'الحلقة',
    video: 'الفيديو', audio: 'الصوت', subtitles: 'الترجمة', general: 'معلومات عامة',
    container: 'الحاوية', duration: 'المدة', size: 'الحجم', bitrate: 'معدل البت', bits: 'بت',
    forced: 'إجبارية', screenshots: 'لقطات الشاشة', files: 'الملفات', notes: 'ملاحظات',
    hours: 'س', minutes: 'د', units: ['بايت', 'كيلوبايت', 'ميغابايت', 'غيغابايت', 'تيرابايت'],
  },
};

export function isDescriptionLanguage(value: unknown): value is DescriptionLanguage {
  return typeof value === 'string' && (DESCRIPTION_LANGUAGES as readonly string[]).includes(value);
}
