const {
	cacheStorage,
	CacheStorageGroup,
	getManagedCacheStorage,
} = require('../cache');
const insure = require('./insure');
const select = require('./select');
const request = require('../request');
const { logScope } = require('../logger');

const logger = logScope('provider/jellyfin');

// jellyfin的API地址
const JELLYFIN_API_URL =
	process.env.JELLYFIN_API_URL;
// jellyfin的API key
const JELLYFIN_API_KEY = process.env.JELLYFIN_API_KEY;
// jellyfin的用户ID（用于获取用户的音乐库）
const JELLYFIN_USER_ID = process.env.JELLYFIN_USER_ID;
// 是否强制匹配音源
const JELLYFIN_FORCE_MATCH = process.env.JELLYFIN_FORCE_MATCH === 'true';

const format = (song) => {
	return {
		id: song.Id,
		name: song.Name,
		album: { id: song.AlbumId, name: song.Album },
		artists: song.ArtistItems.map(({ Id, Name }) => ({
			id: Id,
			name: Name,
		})),
        duration: song.RunTimeTicks / 10000,
	};
};

const search = (info) => {
    if(!JELLYFIN_API_URL || !JELLYFIN_API_KEY || !JELLYFIN_USER_ID) {
        logger.error('Jellyfin API URL, API Key, or User ID is not set in environment variables.');
        return Promise.reject();
    }
    const artists = info.artists.map(artist => artist.name);
	const url =
		`${JELLYFIN_API_URL}/Users/${JELLYFIN_USER_ID}/Items?` +
		'IncludeItemTypes=Audio&Recursive=true' +
		`&SearchTerm=${encodeURIComponent(info.name)}` +
		`&api_key=${JELLYFIN_API_KEY}`;
	return request('GET', url)
		.then((response) => response.json())
		.then((jsonBody) => {
			const list = jsonBody.Items.map(format);
            // 筛选出存在于artists数组中的artist的歌曲
            const filteredList = list.filter(song => {
                const songArtists = song.artists.map(artist => artist.name);
                return songArtists.some(artist => artists.includes(artist));
            });
            // 如果找不到，则使用已有的list进行匹配
            if (!JELLYFIN_FORCE_MATCH && filteredList.length === 0) {
                const matched = select(list, info);
			    return matched ? matched.id : Promise.reject();
            }
			const matched = select(filteredList, info);
			return matched ? matched.id : Promise.reject();
		});
};

const track = (id) => {
	const url =
		`${JELLYFIN_API_URL}/Audio/${id}/universal` +
		`?ApiKey=${JELLYFIN_API_KEY}` +
		`&Container=
opus,webm|opus,ts|mp3,mp3,aac,m4a|aac,m4b|aac,flac,webma,webm|webma,wav,ogg` +
        `&UserId=${JELLYFIN_USER_ID}`;
	try {
        return url;
	} catch {
		insure().jellyfin.track(id);
	}
};
const cs = getManagedCacheStorage('provider/jellyfin');
const check = (info) => cs.cache(info, () => search(info)).then(track);

module.exports = { check, track };
