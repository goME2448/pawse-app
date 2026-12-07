/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file seedDomainMap.js
 * @description Seeds or updates the global DomainCategoryMap document in MongoDB.
 * @module seedDomainMap
 */

/**
 * Seeds or updates the global DomainCategoryMap document.
 * Run: node seedDomainMap.js
 *
 * Category keys match the existing policy system keys exactly, as used throughout
 * the codebase in policies, shields, and compliance monitoring.
 *
 * NOTE: openai.com belongs ONLY in "Productivity & Finance" (matching Apple's
 * Screen Time categorization). It is intentionally absent from "Creativity".
 */
require('./config/secrets').loadEnvironment();
const mongoose = require('mongoose');
const DomainCategoryMap = require('./models/DomainCategoryMap');

const DOMAIN_MAP = {
    version: '2026-03-25-001',
    categories: {

        'Social': {
            domains: [
                // TikTok
                'tiktok.com', 'musical.ly',
                // Snapchat
                'snapchat.com', 'snap.com', 'bitmoji.com',
                // Instagram
                'instagram.com', 'cdninstagram.com',
                // Facebook
                'facebook.com', 'fb.com', 'fbcdn.net', 'fbsbx.com',
                // Twitter/X
                'twitter.com', 'x.com', 't.co', 'twimg.com',
                // Reddit
                'reddit.com', 'redd.it', 'redditmedia.com', 'redditstatic.com',
                // Discord
                'discord.com', 'discord.gg', 'discordapp.com', 'discord.media',
                // Threads
                'threads.net',
                // Pinterest
                'pinterest.com', 'pinimg.com',
                // Tumblr
                'tumblr.com',
                // WhatsApp
                'whatsapp.com', 'whatsapp.net',
                // Telegram
                'telegram.org', 't.me', 'telegram.me',
                // BeReal
                'bereal.com', 'bfrealapi.com',
                // Lemon8
                'lemon8-app.com',
                // LinkedIn
                'linkedin.com',
                // GroupMe
                'groupme.com',
                // Kik
                'kik.com',
                // Anonymous / teen social
                'yikyak.com', 'ngl.link', 'sendit.ch',
                // Teen social / friend-finding
                'yubo.live', 'wizz.chat',
                // Bluesky
                'bsky.app', 'bsky.social'
            ],
            wildcards: [
                '*.tiktok.com', '*.tiktokv.com', '*.tiktokcdn.com', '*.musical.ly',
                '*.snapchat.com', '*.snap.com', '*.sc-cdn.net', '*.snapkit.co',
                '*.instagram.com', '*.cdninstagram.com',
                '*.facebook.com', '*.fb.com', '*.fbcdn.net',
                '*.twitter.com', '*.x.com', '*.twimg.com',
                '*.reddit.com', '*.redditmedia.com',
                '*.discord.com', '*.discordapp.com', '*.discord.media',
                '*.threads.net',
                '*.pinterest.com', '*.pinimg.com',
                '*.tumblr.com',
                '*.whatsapp.com', '*.whatsapp.net',
                '*.telegram.org',
                '*.bereal.com',
                '*.linkedin.com',
                '*.tinder.com', '*.bumble.com',
                '*.bsky.app', '*.bsky.social'
            ]
        },

        'Games': {
            domains: [
                // Roblox
                'roblox.com', 'rbxcdn.com', 'roblox.qq.com',
                // Minecraft
                'minecraft.net', 'mojang.com',
                // Epic / Fortnite
                'epicgames.com', 'fortnite.com', 'unrealengine.com',
                // Steam
                'steampowered.com', 'steamcommunity.com', 'steamstatic.com',
                // Riot
                'riotgames.com', 'leagueoflegends.com',
                // Supercell
                'supercell.com',
                // EA
                'ea.com',
                // Activision / Blizzard
                'activision.com', 'blizzard.com', 'battle.net',
                // Nintendo
                'nintendo.com', 'nintendo.net',
                // Browser games
                'coolmathgames.com', 'coolmath-games.com', 'poki.com', 'crazygames.com',
                'y8.com', 'kongregate.com', 'newgrounds.com', 'iogames.space',
                'krunker.io', 'slither.io', 'agar.io', 'miniclip.com',
                // Xbox
                'xbox.com',
                // PlayStation
                'playstation.com',
                // Genshin Impact / HoYoverse
                'mihoyo.com', 'hoyoverse.com', 'hoyolab.com',
                // Among Us
                'innersloth.com',
                // King (Candy Crush, etc.)
                'king.com',
                // "Unblocked games" sites (students specifically search for these)
                'unblockedgames66.com', 'unblockedgames76.com', 'unblockedgames77play.com',
                'tyrone-unblocked-games.com', 'sites.google.com',
                '1v1.lol', 'shellshock.io', 'ev.io',
                // Cloud gaming (play any game through browser)
                'now.gg', 'play.geforcenow.com',
                // Gambling / betting (growing teen issue)
                'draftkings.com', 'fanduel.com', 'stake.com', 'bovada.lv'
            ],
            wildcards: [
                '*.roblox.com', '*.rbxcdn.com',
                '*.minecraft.net', '*.mojang.com',
                '*.epicgames.com', '*.fortnite.com',
                '*.steampowered.com', '*.steamcommunity.com', '*.steamstatic.com',
                '*.riotgames.com',
                '*.supercell.com',
                '*.ea.com',
                '*.blizzard.com', '*.battle.net',
                '*.xbox.com',
                '*.playstation.com',
                '*.mihoyo.com', '*.hoyoverse.com',
                '*.now.gg',
                '*.draftkings.com', '*.fanduel.com'
            ]
        },

        'Entertainment': {
            domains: [
                // YouTube
                'youtube.com', 'youtu.be', 'ytimg.com', 'googlevideo.com', 'youtube-nocookie.com',
                // Netflix
                'netflix.com', 'nflxvideo.net', 'nflximg.net', 'nflxso.net', 'nflxext.com',
                // Hulu
                'hulu.com', 'hulustream.com',
                // Disney+
                'disneyplus.com', 'disney-plus.net', 'bamgrid.com', 'dssott.com',
                // HBO / Max
                'max.com', 'hbomax.com',
                // Twitch
                'twitch.tv', 'jtvnw.net', 'ttvnw.net',
                // Spotify
                'spotify.com', 'scdn.co', 'spotifycdn.com', 'spotify.design',
                // Apple Music
                'music.apple.com',
                // SoundCloud
                'soundcloud.com', 'sndcdn.com',
                // Prime Video
                'primevideo.com',
                // Crunchyroll
                'crunchyroll.com',
                // Peacock
                'peacocktv.com',
                // Paramount+
                'paramountplus.com',
                // Tubi
                'tubitv.com',
                // Dailymotion
                'dailymotion.com',
                // Vimeo
                'vimeo.com', 'vimeocdn.com',
                // Pandora
                'pandora.com',
                // iHeart
                'iheart.com',
                // Deezer
                'deezer.com',
                // Streaming alternatives
                'kick.com', 'rumble.com', 'bilibili.com',
                // Manga / anime / reading
                'webtoons.com', 'wattpad.com', 'mangadex.org', 'mangakakalot.com',
                'archiveofourown.org'
            ],
            wildcards: [
                '*.youtube.com', '*.ytimg.com', '*.googlevideo.com',
                '*.netflix.com', '*.nflxvideo.net', '*.nflximg.net',
                '*.hulu.com',
                '*.disneyplus.com', '*.bamgrid.com', '*.dssott.com',
                '*.max.com',
                '*.twitch.tv', '*.jtvnw.net',
                '*.spotify.com', '*.scdn.co', '*.spotifycdn.com',
                '*.soundcloud.com',
                '*.crunchyroll.com',
                '*.vimeo.com',
                '*.kick.com', '*.rumble.com', '*.bilibili.com',
                '*.webtoons.com', '*.wattpad.com'
            ]
        },

        'Shopping & Food': {
            domains: [
                // Major retailers
                'amazon.com', 'ebay.com', 'walmart.com', 'target.com', 'bestbuy.com',
                // Fashion / fast fashion
                'shein.com', 'temu.com', 'romwe.com', 'zaful.com',
                // Sneakers / resale
                'stockx.com', 'goat.com', 'grailed.com', 'depop.com', 'poshmark.com',
                // Food delivery
                'doordash.com', 'ubereats.com', 'grubhub.com', 'postmates.com',
                'instacart.com', 'seamless.com',
                // Restaurants
                'starbucks.com', 'chipotle.com', 'mcdonalds.com', 'chick-fil-a.com',
                // Marketplace / other
                'etsy.com', 'wish.com', 'nike.com', 'adidas.com'
            ],
            wildcards: [
                '*.amazon.com',
                '*.ebay.com',
                '*.shein.com',
                '*.temu.com',
                '*.doordash.com',
                '*.ubereats.com',
                '*.instacart.com'
            ]
        },

        'Creativity': {
            domains: [
                // Canva
                'canva.com',
                // Figma
                'figma.com',
                // Adobe
                'adobe.com', 'creativecloud.com',
                // Picsart
                'picsart.com',
                // VSCO
                'vsco.co',
                // CapCut
                'capcut.com',
                // BandLab
                'bandlab.com',
                // Soundtrap
                'soundtrap.com',
                // Midjourney
                'midjourney.com',
                // Leonardo.ai
                'leonardo.ai'
                // NOTE: openai.com is intentionally NOT here — it belongs in Productivity & Finance
            ],
            wildcards: [
                '*.canva.com',
                '*.figma.com',
                '*.adobe.com',
                '*.creativecloud.com',
                '*.picsart.com',
                '*.capcut.com'
            ]
        },

        'Information & Reading': {
            domains: [
                // News
                'cnn.com', 'bbc.com', 'nytimes.com', 'washingtonpost.com', 'foxnews.com',
                'nbcnews.com', 'abcnews.go.com', 'apnews.com', 'reuters.com',
                // Blogs / newsletters
                'medium.com', 'substack.com',
                // Reference
                'wikipedia.org', 'wikimedia.org', 'quora.com',
                'stackexchange.com', 'stackoverflow.com'
            ],
            wildcards: [
                '*.cnn.com',
                '*.bbc.com',
                '*.nytimes.com',
                '*.medium.com',
                '*.substack.com',
                '*.wikipedia.org'
            ]
        },

        'Productivity & Finance': {
            domains: [
                // Google Workspace
                'docs.google.com', 'sheets.google.com', 'slides.google.com', 'drive.google.com',
                // Microsoft 365
                'office.com', 'microsoft365.com', 'onedrive.com',
                // Notion / notes
                'notion.so', 'evernote.com', 'todoist.com',
                // Project management
                'trello.com', 'asana.com',
                // AI assistants (all placed here per Apple Screen Time categorization)
                'chatgpt.com', 'chat.openai.com', 'openai.com',
                'claude.ai', 'anthropic.com',
                'gemini.google.com', 'bard.google.com',
                'perplexity.ai',
                'character.ai',
                'copilot.microsoft.com',
                // AI chat / roleplay (popular with teens, minimal safety guardrails)
                'janitor.ai', 'crushon.ai', 'chai-app.com', 'spicychat.ai',
                // Finance / crypto
                'robinhood.com', 'coinbase.com', 'venmo.com', 'cashapp.com',
                'crypto.com', 'binance.com'
            ],
            wildcards: [
                '*.office.com',
                '*.microsoft365.com',
                '*.notion.so',
                '*.openai.com',
                '*.claude.ai',
                '*.anthropic.com',
                '*.perplexity.ai',
                '*.character.ai',
                '*.robinhood.com',
                '*.coinbase.com'
            ]
        },

        'Education': {
            domains: [
                // Learning platforms
                'khanacademy.org', 'coursera.org', 'edx.org', 'duolingo.com',
                // Study tools
                'quizlet.com', 'brainly.com',
                // LMS
                'classroom.google.com', 'schoology.com',
                // Homework help
                'chegg.com', 'photomath.com', 'mathway.com', 'bartleby.com', 'slader.com'
            ],
            wildcards: [
                '*.khanacademy.org',
                '*.coursera.org',
                '*.duolingo.com',
                '*.quizlet.com',
                '*.chegg.com'
            ]
        },

        'Utilities': {
            domains: [
                // VPN services
                'nordvpn.com', 'expressvpn.com', 'surfshark.com', 'protonvpn.com',
                'privateinternetaccess.com', 'windscribe.com', 'tunnelbear.com', 'hotspotshield.com',
                'mullvad.net', 'cyberghostvpn.com', 'strongvpn.com', 'ipvanish.com',
                // Proxy / WARP
                '1.1.1.1', 'warp.plus',
                // Web proxy sites (students use these to bypass school filters)
                'hide.me', 'kproxy.com', 'proxysite.com', 'croxyproxy.com',
                'hidester.com', 'filterbypass.me', 'unblockvideos.com',
                'blockaway.net', 'free-proxy.com', 'vpnbook.com',
                'hideproxy.me', 'weboproxy.com', 'plainproxy.com',
                // URL shorteners (used to share bypass links)
                'bit.ly', 'tinyurl.com', 'linktr.ee', 'rb.gy', 't.ly',
                // Cloud storage
                'dropbox.com', 'box.com',
                // Communication / collaboration
                'zoom.us', 'teams.microsoft.com', 'slack.com',
                // DNS-over-HTTPS endpoints (block to prevent DoH bypass of tunnel)
                'mozilla.cloudflare-dns.com', 'dns.google', 'cloudflare-dns.com',
                'dns.quad9.net', 'doh.opendns.com',
                // Tor / anonymization
                'torproject.org'
            ],
            wildcards: [
                '*.nordvpn.com',
                '*.expressvpn.com',
                '*.surfshark.com',
                '*.protonvpn.com',
                '*.mullvad.net',
                '*.hide.me',
                '*.croxyproxy.com',
                '*.proxysite.com',
                '*.dropbox.com',
                '*.zoom.us',
                '*.torproject.org'
            ]
        }

    }
};

/**
 * @async
 * @function seed
 * @description Connects to MongoDB, upserts the single DomainCategoryMap document,
 * then disconnects. Creates the document if none exists; updates version and categories
 * if one already exists.
 * @returns {Promise<void>}
 * @throws Will log and exit with code 1 on any error.
 */
async function seed() {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const existing = await DomainCategoryMap.findOne();
    if (existing) {
        existing.version = DOMAIN_MAP.version;
        existing.categories = DOMAIN_MAP.categories;
        await existing.save();
        console.log(`Updated domain map to version ${DOMAIN_MAP.version}`);
    } else {
        await DomainCategoryMap.create(DOMAIN_MAP);
        console.log(`Created domain map version ${DOMAIN_MAP.version}`);
    }

    await mongoose.disconnect();
    console.log('Done');
}

seed().catch(err => {
    console.error(err);
    process.exit(1);
});
