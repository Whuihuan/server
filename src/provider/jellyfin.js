const { getManagedCacheStorage } = require('../cache');
const select = require('./select');
const request = require('../request');
const { logScope } = require('../logger');

const logger = logScope('provider/jellyfin');

// jellyfin的API地址
const JELLYFIN_API_URL = process.env.JELLYFIN_API_URL;
// jellyfin的API key
const JELLYFIN_API_KEY = process.env.JELLYFIN_API_KEY;
// jellyfin的用户ID（用于获取用户的音乐库）
const JELLYFIN_USER_ID = process.env.JELLYFIN_USER_ID;
// 是否强制匹配音源
const JELLYFIN_FORCE_MATCH = process.env.JELLYFIN_FORCE_MATCH === 'true';

// Jellyfin 12.x only accepts the API key in the `Authorization` header; the
// old `?api_key=` query parameter no longer authenticates (`Items` answers 401).
const authHeader = () => ({
	Authorization: `MediaBrowser Token=${JELLYFIN_API_KEY}`,
});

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
	if (!JELLYFIN_API_URL || !JELLYFIN_API_KEY || !JELLYFIN_USER_ID) {
		logger.error(
			'Jellyfin API URL, API Key, or User ID is not set in environment variables.'
		);
		return Promise.reject();
	}
	const artists = info.artists.map((artist) => artist.name);
	// Jellyfin 12.x removed `/Users/{userId}/Items` in favour of the global
	// `/Items` endpoint with a `userId` query parameter.
	const url =
		`${JELLYFIN_API_URL}/Items?userId=${JELLYFIN_USER_ID}` +
		'&IncludeItemTypes=Audio&Recursive=true' +
		`&searchTerm=${encodeURIComponent(info.name)}`;
	return request('GET', url, authHeader())
		.then((response) => response.json())
		.then((jsonBody) => {
			const list = jsonBody.Items.map(format);
			// 筛选出存在于artists数组中的artist的歌曲
			const filteredList = list.filter((song) => {
				const songArtists = song.artists.map((artist) => artist.name);
				return songArtists.some((artist) => artists.includes(artist));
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

// Jellyfin 12.x only accepts the API key in the Authorization header, which
// the music client cannot send when it fetches the returned URL, so hand out
// the static stream (public in 12.x). The `api_key` query keeps older servers
// working, where the stream still authenticates by query parameter.
const track = (id) =>
	`${JELLYFIN_API_URL}/Audio/${id}/stream?static=true` +
	`&api_key=${JELLYFIN_API_KEY}`;
const cs = getManagedCacheStorage('provider/jellyfin');
const check = (info) => cs.cache(info, () => search(info)).then(track);

module.exports = { check, track };
