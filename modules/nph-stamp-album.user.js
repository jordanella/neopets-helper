// ==UserScript==
// @name         Neopets Helper — Stamp Album
// @namespace    neopets-helper
// @version      1.0.0
// @description  Enhances stamp album navigation with grouped buttons and grayscale placeholders for missing stamps. Install the optional "Neopets Helper — Stamp Album Placeholders Updater" userscript to unlock a "Check JellyNeo for Updates" button that fills placeholders for newly-released stamps with no script update.
// @author       jordanella (https://github.com/jordanella)
// @homepageURL  https://github.com/jordanella/neopets-helper
// @supportURL   https://github.com/jordanella/neopets-helper/issues
// @match        https://www.neopets.com/stamps.phtml*
// @match        https://neopets.com/stamps.phtml*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const NPH = window.NPH;
  if (!NPH) { console.warn('[NPH Stamps] Shared library not loaded'); return; }

  NPH.registerModule({
    id: 'stamp-album',
    name: 'Stamp Album',
    description: 'Grouped navigation and ghost stamp placeholders for the stamp album. With the optional "JellyNeo Updater" userscript installed, adds a "Check JellyNeo" button that fills placeholders for newly-released stamps without a script update.',
    version: '1.0.0',
    author: 'jordanella',
    category: 'helper',
    tags: ['stamps', 'album', 'collection', 'navigation', 'jellyneo'],
    defaultEnabled: true,
    keys: ['nph:stamp-progress', 'nph:stamp-jn-cache'],
    requires: { lib: '>=1.0.0', modules: ['items'] },
    init() { main(); },
  });

  if (!NPH.isModuleEnabled('stamp-album')) return;

  // ─── URL State ──────────────────────────────────────────────────────────────

  const params = new URLSearchParams(window.location.search);
  const pageType = params.get('type') || '';
  const pageId = parseInt(params.get('page_id'), 10);
  const owner = params.get('owner') || '';
  const isAlbumPage = pageType === 'album' && !isNaN(pageId);

  // ─── Page Definitions & Grouping ────────────────────────────────────────────

  const PAGES = [
    { id: 1,  name: 'Mystery Island' },
    { id: 2,  name: 'Virtupets' },
    { id: 3,  name: 'Tyrannia' },
    { id: 4,  name: 'Haunted Woods' },
    { id: 5,  name: 'Neopia Central' },
    { id: 6,  name: 'NeoQuest' },
    { id: 7,  name: 'Snowy Valley' },
    { id: 8,  name: 'Meridell vs. Darigan' },
    { id: 9,  name: 'Lost Desert' },
    { id: 10, name: 'The Battledome' },
    { id: 11, name: 'Coins' },
    { id: 12, name: 'Battle For Meridell' },
    { id: 13, name: 'NeoQuest II' },
    { id: 14, name: 'Other' },
    { id: 15, name: 'Space Station Coins' },
    { id: 16, name: 'Evil Coconuts' },
    { id: 17, name: 'Sea Shells' },
    { id: 18, name: 'Maraquan' },
    { id: 19, name: 'Altador' },
    { id: 20, name: 'Shenkuu' },
    { id: 21, name: 'Charms' },
    { id: 22, name: 'Other II' },
    { id: 23, name: 'Faerieland' },
    { id: 24, name: 'Scarabs' },
    { id: 25, name: 'Moltara' },
    { id: 26, name: 'Maractite Coins' },
    { id: 27, name: 'Qasala' },
    { id: 28, name: 'Treasures of the Deep' },
    { id: 29, name: 'Krawk Island' },
    { id: 30, name: 'Neovia' },
    { id: 31, name: 'Charms II' },
    { id: 32, name: 'Mobile Apps' },
    { id: 33, name: 'Other III' },
    { id: 34, name: 'Sea Shells II' },
    { id: 35, name: 'Neopia Central II' },
    { id: 36, name: 'Tyrannia II' },
    { id: 37, name: 'Snowy Valley II' },
    { id: 38, name: 'Evil Coconuts II' },
    { id: 39, name: 'Scarabs II' },
    { id: 40, name: 'Coins Part Deux Revenge of Coin' },
    { id: 41, name: 'Other IV' },
    { id: 42, name: 'Card Collector' },
    { id: 43, name: 'Virtupets II' },
    { id: 44, name: 'Faerieland II' },
    { id: 45, name: 'Grey' },
    { id: 46, name: 'Plushies' },
    { id: 47, name: 'Other V' },
    { id: 48, name: 'Business Cards' },
    { id: 49, name: 'Charms III' },
  ];

  // ─── Per-Page Progress Storage ────────────────────────────────────────────
  // Stores { [pageId]: { owned, total } } in localStorage.
  // Updated each time you visit your own album page.

  const PROGRESS_KEY = 'nph:stamp-progress';

  function loadProgress() {
    try { return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {}; }
    catch { return {}; }
  }

  function savePageProgress(pid, owned, total) {
    const progress = loadProgress();
    progress[pid] = { owned, total };
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  }

  // ─── Ghost Stamp Mappings ───────────────────────────────────────────────────
  // Each page_id maps to an array of 25 slots (5×5 grid).
  // Each slot is either null (no mapping yet) or an object:
  //   { name: 'Stamp Name', image: '//images.neopets.com/items/stamp_xxx.gif' }
  //
  // Fill these in to show grayscale placeholders for missing stamps.

  // ── Helper: shorthand for stamp entries ──
  function S(name, image) { return { name: name, image: image.replace('https:', '') }; }

  const STAMP_MAP = {
    // Page 0: Front Page (no data)
    0: Array(25).fill(null),

    // Page 1: Mystery Island
    1: [
      S('Mystery Island Kougra Stamp','stamp_mys_kou.gif'),
      S('Mystery Island Aishas Stamp','stamp_mys_ais.gif'),
      S('Coco Stamp','stamp_mys_coc.gif'),
      S('Jhuidah Stamp','stamp_jhuidah1.gif'),
      S('Island Native Stamp','stamp_mys_nat.gif'),
      S('Mystery Island Hut Stamp','stamp_mys_mys.gif'),
      S('Assorted Fruits Stamp','stamp_mys_fru.gif'),
      S('Triangular Flotsam Stamp','stamp_island_flotsam.gif'),
      S('Zeenana Stamp','stamp_island_fruit.gif'),
      S('Mystery Island Grarrl Stamp','stamp_island_grarrl.gif'),
      S('Island Acara Stamp','stamp_island_acara.gif'),
      S('Haiku Stamp','stamp_island_haiku.gif'),
      S('Mystery Island Heads Stamp','stamp_island_heads.gif'),
      S('Bottle of Sand Stamp','stamp_island_sand.gif'),
      S('Island Uni Stamp','stamp_island_uni.gif'),
      S('Mystery Island Chef Stamp','stamp_island_chef.gif'),
      S('Tombola Stamp','stamp_island_tombola.gif'),
      S('Mystery Island Kiko Stamp','stamp_island_kiko.gif'),
      S('Island Mystic Stamp','stamp_mys_mystic.gif'),
      S('Ryshu Stamp','stamp_mys_ryshu.gif'),
      S('Need a Better Printer Stamp','stamp_misprint1.gif'),
      S('Upside Down Island Acara Stamp','stamp_misprint2.gif'),
      S('One Hundred Million Neopoint Stamp','stamp_misprint3.gif'),
      S('Misaligned Printer Stamp','stamp_misprint4.gif'),
      S('Nibbled Cooking Pot Stamp','stamp_mys_pongo.gif'),
    ],

    // Page 2: Virtupets
    2: [
      S('Grimilix Stamp','stamp_spa_better.gif'),
      S('Neopet Version 2 Stamp','stamp_spa_npv2.gif'),
      S('Gormball Stamp','stamp_spa_gorm.gif'),
      S('Splat-A-Sloth Stamp','stamp_spa_splat.gif'),
      S('Dr. Sloth Stamp','stamp_spa_sloth.gif'),
      S('Space Faerie Stamp','stamp_spa_faerie2.gif'),
      S('Grinning Sloth Stamp','stamp_space_sloth2.gif'),
      S('Zygorax Stamp','stamp_space_zygorax.gif'),
      S('Purple Grundo Stamp','stamp_space_grundo.gif'),
      S('Commander Garoo Stamp','stamp_space_garoo.gif'),
      S('Roast Gargapple Stamp','stamp_space_food.gif'),
      S('N4 Bot Stamp','stamp_space_n4bot.gif'),
      S('Blarthrox Stamp','stamp_blarthrox.gif'),
      S('Tazzalor Stamp','stamp_zyrolon.gif'),
      S('Zyrolon Stamp','stamp_tazzalor.gif'),
      S('Advert Attack Stamp','stamp_advert_attack.gif'),
      S('Evil Fuzzles Stamp','sta_space_evilfuzzles.gif'),
      S('Gargarox Isafuhlarg Stamp','sta_space_grundochef.gif'),
      S('Mutant Grundo Stamp','sta_space_mutantgrundo.gif'),
      S('Zurroball Stamp','sta_space_zurroball.gif'),
      S('Double Printed Evil Fuzzle Stamp','stamp_spa_evil.gif'),
      S('Inverted Space Faerie Stamp','stamp_spa_faerie.gif'),
      S('Grundo Warehouse Stamp','sta_grundo.gif'),
      S('Virtupets Space Station Stamp','sta_space.gif'),
      S('Holographic Virtupets Stamp','sta_logo.gif'),
    ],

    // Page 3: Tyrannia
    3: [
      S('Chomby Stamp','stamp_tyrannia_chomby.gif'),
      S('Tyrannian Elephante Stamp','stamp_tyrannia_elephante.gif'),
      S('Grarrg Stamp','stamp_tyrannia_grarrl.gif'),
      S('Tyrannian Kougra Stamp','stamp_tyrannia_kougra.gif'),
      S('Tyrannia Stamp','stamp_tyrannia_landscape.gif'),
      S('Omelette Stamp','stamp_tyrannia_omelette.gif'),
      S('Tar Pit Stamp','stamp_tyrannia_tarpit.gif'),
      S('Wock Til You Drop Stamp','stamp_tyrannia_wock.gif'),
      S('Tyrannian Grarrl Stamp','stamp_tyrannia_night.gif'),
      S('Chunk of Meat Stamp','stamp_tyrannia_meat.gif'),
      S('Tyrannian Kyrii Stamp','stamp_tyrannia_kyrii.gif'),
      S('Tyrannian JubJub Stamp','stamp_tyrannia_jubjub.gif'),
      S('Tyrannian Korbat Stamp','stamp_tyrannia_korbat.gif'),
      S('Tyrannian Blumaroo Stamp','stamp_tyrannia_blum.gif'),
      S('Tyrannian Plateau Stamp','stamp_tyr_plateau.gif'),
      S('Flying Korbats Stamp','stamp_tyr_korbat.gif'),
      S('Stone Armchair Stamp','stamp_tyrannia_furn1.gif'),
      S('Giant Leaf Curtains Stamp','stamp_tyrannia_furn2.gif'),
      S('Bone Chair Stamp','stamp_tyrannia_furn3.gif'),
      S('Tyrannian Usul Stamp','stamp_tyrannia_usul.gif'),
      S('Monocerous Stamp','stamp_tyrannia_monocerous.gif'),
      S('Kyruggi Stamp','stamp_tyrannia_kyruggi.gif'),
      S('Discovery of Fire Stamp','stamp_tyrannia_fire.gif'),
      S('Shiny Monoceraptor Stamp','stamp_tyrannia_mono.gif'),
      S('Stone Stamp','stamp_tyr_stone.gif'),
    ],

    // Page 4: Haunted Woods
    4: [
      S('Brain Tree Stamp','stamp_hal_brain.gif'),
      S('Esophagor Stamp','stamp_hal_esoph.gif'),
      S('Fetch! Stamp','stamp_hal_fetch.gif'),
      S('Haunted Mansion Stamp','stamp_hal_house.gif'),
      S('Spyder Stamp','stamp_hal_spyder.gif'),
      S('Scary Tree Stamp','stamp_hal_trees.gif'),
      S('Hubrid Nox Stamp','stamp_haunted_hubrid.gif'),
      S('Mutant Usul Stamp','stamp_haunted_mutantusul.gif'),
      S('Rock Stamp','stamp_haunted_petrock.gif'),
      S('Carnival of Terror Stamp','stamp_haunted_carnival.gif'),
      S('Korbats Lab Stamp','stamp_hal_korbatslab.gif'),
      S('Luperus Left Head Stamp','stamp_haunted_cerbekusleft.gif'),
      S('Luperus Centre Head Stamp','stamp_haunted_cerbekuscenter.gif'),
      S('Luperus Right Head Stamp','stamp_haunted_cerbekusright.gif'),
      S('Halloween Aisha Stamp','stamp_hal_aishahal.gif'),
      S('Spooky Gravestone Stamp','stamp_hal_rip.gif'),
      S('Moonlit Werelupe Stamp','stamp_hal_were.gif'),
      S('Moonlit Esophagor Stamp','stamp_hal_eso.gif'),
      S('Edna the Zafara Stamp','stamp_edna.gif'),
      S('Glowing Brain Tree Stamp','stamp_hal_tree.gif'),
      S('ARGH!!!! DONNA STAMP','stamp_hal_scary.gif'),
      S('Count Von Roo Stamp','stamp_haunted_vonroo.gif'),
      S('Misprint Meuka Stamp','stamp_hal_meucapound.gif'),
      S('Holographic Magax Stamp','stamp_hal_magax.gif'),
      S('Foil Slorg Stamp','stamp_hal_slorg.gif'),
    ],

    // Page 5: Neopia Central
    5: [
      S('Alien Aisha Vending Stamp','stamp_neo_alienvend.gif'),
      S('Orange Skeith Stamp','stamp_skeith_orange.gif'),
      S('Skeith Bank Manager Stamp','stamp_skeith_bank.gif'),
      S('Robot Skeith Stamp','stamp_skeith_robot.gif'),
      S('Huberts Hot Dogs Stamp','stamp_neo_hotdog.gif'),
      S('Wishing Well Stamp','stamp_neo_well.gif'),
      S('Money Tree Stamp','stamp_neo_money.gif'),
      S('Rainbow Pool Stamp','stamp_neo_rainbow.gif'),
      S('Kauvara Stamp','stamp_neo_kauvara.gif'),
      S('Shop Wizard Stamp','stamp_neo_shopwiz.gif'),
      S('Book Shop Nimmo Stamp','stamp_neo_book.gif'),
      S('Petpets Stamp','stamp_neo_petpets.gif'),
      S('Seasonal Stamp','ad_seasonalstamp.gif'),
      S('Neolodge Stamp','stamp_nc_lodge.gif'),
      S('Year 5 Stamp','ad_year5stamp.gif'),
      S('Deluxe Money Tree Stamp','stamp_nc_tree.gif'),
      S('Neopian Hospital Stamp','sta_gelert_doctor.gif'),
      S('Jelly Pop Stamp','stamp_jelly_pop.gif'),
      S('Jelly World Stamp','stamp_jelly_world.gif'),
      S('Usukiland Stamp','sta_usukiland.gif'),
      S('Super Bright Rainbow Pool Stamp','stamp_nc_rain.gif'),
      S('Foil Food Shop Stamp','stamp_neo_food_foil.gif'),
      S('Chocolate Factory Stamp','sta_chocfactory.gif'),
      S('Midnight Jelly World Stamp','stamp_jelly_night.gif'),
      S('Neopia Central Scene Stamp','sta_aerial.gif'),
    ],

    // Page 6: NeoQuest
    6: [
      S('NeoQuest Logo Stamp','stamp_nq_logo.gif'),
      S('NeoQuest Hero Stamp','stamp_nq_hero.gif'),
      S('Jahbal Stamp','stamp_nq_jahbal.gif'),
      S('Rotting Skeleton Stamp','stamp_neoquest_skeleton.gif'),
      S('Mist Kougra Stamp','stamp_neoquest_mistkougra.gif'),
      S('Plains Aisha Stamp','stamp_neoquest_aisha.gif'),
      S('Two Rings Archmagus Stamp','stamp_neoquest_archmagus.gif'),
      S('Boraxis The Healer Stamp','stamp_neoquest_boraxis.gif'),
      S('Two Rings Crusader Stamp','stamp_neoquest_crusader.gif'),
      S('Pomanna Stamp','stamp_neoquest_pomanna.gif'),
      S('Mokti and Rikti Stamp','stamp_mokti_rikti.gif'),
      S('Mr Irgo Stamp','stamp_neoquest_irgo.gif'),
      S('Black Bearog Stamp','stamp_neoquest_bearog.gif'),
      S('GateKeeper Stamp','stamp_gatekeeper.gif'),
      S('Leirobas Stamp','stamp_leirobas.gif'),
      S('Archmagus of Roo Stamp','stamp_neoquest_archmagusroo.gif'),
      S('Golden Mr Irgo Stamp','stamp_mr_irgo.gif'),
      S('Zombie Faleinn Stamp','sta_faleinn.gif'),
      S('Kreai Stamp','sta_kreai.gif'),
      S('Morax Dorangis Stamp','sta_morgaxdorangis.gif'),
      S('Guardian Of Spectral Magic Stamp','sta_spectralmagic.gif'),
      S('Tylix Stamp','sta_tylix.gif'),
      S('Eleus Stamp','sta_eleus.gif'),
      S('Gors The Mighty Stamp','sta_gors.gif'),
      S('Xantan Stamp','sta_xantan.gif'),
    ],

    // Page 7: Snowy Valley
    7: [
      S('Snow Wars Catapult Stamp','stamp_snowy_snowwars.gif'),
      S('Rainbow Slushie Stamp','stamp_snowy_slushie.gif'),
      S('Frosty Snowman Stamp','stamp_snowy_man.gif'),
      S('Wintery Petpet Shop Stamp','stamp_snowy_ginger.gif'),
      S('Wintery Bruce Stamp','stamp_snowy_bruce.gif'),
      S('Christmas Meerca Stamp','stamp_snowy_meerca.gif'),
      S('Terror Mountain Scene Stamp','stamp_snowy_valley.gif'),
      S('Igloo Garage Sale Stamp','stamp_snowy_igloo.gif'),
      S('Rink Runner Stamp','stamp_snowy_rink.gif'),
      S('Christmas Kougra Stamp','stamp_snowy_kougra.gif'),
      S('Christmas Uni Stamp','sta_christmasuni.gif'),
      S('Christmas Zafara Stamp','stamp_snowy_zafara.gif'),
      S('Scratchcard Kiosk Stamp','stamp_snowy_wocky.gif'),
      S('Candychan Stamp','stamp_snowy_candychan.gif'),
      S('Grundo Snow Throw Stamp','sta_grundothrow.gif'),
      S('Stocking Stamp','sta_stocking.gif'),
      S('Cliffhanger Stamp','sta_cliffhanger.gif'),
      S('Christmas Scene Stamp','sta_winter_christmas_kougra.gif'),
      S('SHFISS Stamp','sta_winter_snow_shop.gif'),
      S('Negg Faerie Stamp','stamp_snowy_neggfaerie.gif'),
      S('Snow Faerie Stamp','stamp_snowy_faerie.gif'),
      S('Ski Lodge Stamp','sta_winter_ski_lodge.gif'),
      S('Snowager Stamp','stamp_snowy_snowager.gif'),
      S('Snowbunny Stamp','sta_winter_snowbunny.gif'),
      S('Sticky Snowflake Stamp','sta_winter_sticky_snowflake.gif'),
    ],

    // Page 8: Meridell vs. Darigan
    8: [
      S('Meridell Heroes Stamp','stamp_destruct_fight.gif'),
      S('Darigan Citadel Stamp','stamp_destruct_castle3.gif'),
      S('Meridell Castle Stamp','stamp_destruct_castle2.gif'),
      S('Green Knight Stamp','stamp_destruct_greenknight.gif'),
      S('Lisha vs Zombie Lisha Stamp','stamp_destruct_aisha.gif'),
      S('Morris Stamp','stamp_meridell_morris.gif'),
      S('Skeith Defender Stamp','stamp_meridell_skeithdefender.gif'),
      S('Darigan Moehog Stamp','stamp_meridell_darmoehog.gif'),
      S('Boris Stamp','sta_bfm_lastone.gif'),
      S('Draik Guard Stamp','sta_meridell_draikguard.gif'),
      S('Yellow Knight Stamp','sta_meridell_yellowknight.gif'),
      S('Meridell Shield Stamp','sta_meridell_shield.gif'),
      S('Drackonack Stamp','sta_meridell_drackonack.gif'),
      S('Darigan Shield Stamp','stamp_darigan_shield.gif'),
      S('Darigan Eyrie Stamp','stamp_meridell_dareyrie.gif'),
      S('Turmaculus Stamp','stamp_meridell_turmaculus.gif'),
      S('Darigan Elemental Stamp','stamp_darigan_elemental.gif'),
      S('Illusen Stamp','stamp_meridell_illusen.gif'),
      S('Jeran Stamp','stamp_darigan_jeran.gif'),
      S('Golden Orb Stamp','stamp_orb.gif'),
      S('Zombified Heroes Stamp','stamp_darigan_zombies.gif'),
      S('Lord Darigan Stamp','stamp_darigan.gif'),
      S('King Skarl Stamp','stamp_meridell_skarl.gif'),
      S('Master Vex Stamp','stamp_vex.gif'),
      S('Darigan Spectre Stamp','sta_meridell_dariganspect.gif'),
    ],

    // Page 9: Lost Desert
    9: [
      S('Golden Khamette Stamp','stamp_desert6.gif'),
      S('Desert Petpet Stamp','stamp_desert5.gif'),
      S('Pyramid Sun Rise Stamp','stamp_desert4.gif'),
      S('Lost Desert Grarrl Stamp','stamp_desert3.gif'),
      S('Advisor Wessle Stamp','stamp_desert_wessle.gif'),
      S('Senator Palpus Stamp','stamp_desert_palpus.gif'),
      S('Midnight Desert Lupe Stamp','stamp_desert2.gif'),
      S('Ummagine Stamp','stamp_desert_ummagine.gif'),
      S('Osiris Pottery Stamp','stamp_desert_pottery.gif'),
      S('Senator Barca Stamp','stamp_desert_barca.gif'),
      S('Desert Paintbrush Stamp','stamp_desert_pb.gif'),
      S('Peopatra Stamp','stamp_desert_peopatra.gif'),
      S('Grackle Bug Stamp','sta_gracklebug.gif'),
      S('Princess Sankara Stamp','stamp_desert_sankara.gif'),
      S('Lost Desert Scroll Stamp','stamp_desert1.gif'),
      S('Lost Desert Sphinx Stamp','sta_kacheeksphinx.gif'),
      S('Tug of War Stamp','sta_tugowar.gif'),
      S('Fruit Machine Stamp','sta_fruitmachine.gif'),
      S('Sakhmet Palace Stamp','stamp_desert_sakhmet.gif'),
      S('Holographic Sakhmet City Stamp','sta_sakhmet.gif'),
      S('Geb Stamp','stamp_desert_geb.gif'),
      S('Coltzan Stamp','stamp_desert_coltzan.gif'),
      S('Scarab Stamp','stamp_desert_scarab.gif'),
      S('Lucky Coin Stamp','stamp_desert_coin.gif'),
      S('Holographic Coltzans Shrine Stamp','stamp_desert_shrine.gif'),
    ],

    // Page 10: The Battledome
    10: [
      S('Sword Of Skardsen Stamp','sta_bd_swordofscardsen.gif'),
      S('Attack Pea Stamp','sta_bd_attackpea.gif'),
      S('Slorg Flakes Stamp','sta_bd_slorgflakes.gif'),
      S('Faerie SlingShot Stamp','sta_bd_slingshot.gif'),
      S('Hubrids Puzzle Box Stamp','sta_bd_puzzlebox.gif'),
      S('Eraser of the Dark Faerie Stamp','sta_bd_darkfaerieeraser.gif'),
      S('Jhudoras Bewitched Ring Stamp','sta_jhudoraring.gif'),
      S('Everlasting Crystal Apple Stamp','sta_crystalapple.gif'),
      S('Sword of the Air Faerie Stamp','sta_airsword.gif'),
      S('Jewelled Scarab Stamp','stamp_jeweledscarab.gif'),
      S('Rod of Dark Nova Stamp','stamp_rodofdarknova.gif'),
      S('Jade Scorchstone Stamp','stamp_jadescorchstone.gif'),
      S('Thyoras Tear Stamp','sta_thyoras_tear.gif'),
      S('Exploding Space Bugs Stamp','sta_exploding_space_bugs.gif'),
      S('Monoceraptor Claw Stamp','sta_monoceraptor_claw.gif'),
      S('Wand of the Dark Faerie Stamp','sta_bd_darkwand.gif'),
      S('Alien Aisha Myriad Stamp','sta_myriad.gif'),
      S('Alien Aisha Ray Gun Stamp','sta_bd_alienaishagun.gif'),
      S('Kings Lens Stamp','sta_bd_kings_lens.gif'),
      S('Ring of Sloth Stamp','sta_bd_sloth_ring.gif'),
      S('Illusens Staff Stamp','sta_bd_staff_illusen.gif'),
      S('Shield of Pion Troect Stamp','sta_bd_pion_shield.gif'),
      S('Rainbow Sticky Hand Stamp','sta_rainbowhand.gif'),
      S('Dark Battle Duck Stamp','sta_darkduck.gif'),
      S('Battle Slices Stamp','sta_bd_slices.gif'),
    ],

    // Page 11: Coins
    11: [
      S('Silver Babaa Coin','coin_babaa.gif'),
      S('Book Coin','coin_book.gif'),
      S('Brass Usuki Coin','coin_usuki.gif'),
      S('Money Tree Coin','coin_tree.gif'),
      S('Rainbow Pool Coin','coin_pool.gif'),
      S('Eliv Thade Coin','coin_elivthade.gif'),
      S('Turtum Coin','coin_turtum.gif'),
      S('Silver Buzzer Coin','coin_buzzer.gif'),
      S('Snow PaintBrush Coin','coin_snow_petpet_pb.gif'),
      S('Frozen Snowflake Coin','coi_icy.gif'),
      S('Silver Concert Hall Coin','coi_tyrannian.gif'),
      S('Hasee Coin','coin_hasee.gif'),
      S('Bronze Mystery Island Coin','coi_mystery.gif'),
      S('Golden Scarab Coin','coi_desert.gif'),
      S('Giant Ghostkerchief Coin','coin_gaintghostkerchief.gif'),
      S('Defenders of Neopia Coin','coin_defenders.gif'),
      S('Goo Blaster Coin','coin_gooblaster.gif'),
      S('Larnikin Coin','coin_larnikin.gif'),
      S('PaintBrush Coin','coin_paintbrush.gif'),
      S('Chocolate Factory Coin','coi_chocfactory.gif'),
      S('Battledome Coin','coi_battledome.gif'),
      S('Dr Sloth Coin','coi_sloth.gif'),
      S('Crystal Kauvara Coin','coin_kauvara.gif'),
      S('Neopian Times Coin','coi_quill.gif'),
      S('Emerald Eyrie Coin','coin_emerald_eyrie.gif'),
    ],

    // Page 12: Battle For Meridell
    12: [
      S('Dark Graspberry Stamp','sta_darkgraspberry.gif'),
      S('Gelert Prince Stamp','sta_gelertprince.gif'),
      S('Sunblade Stamp','sta_sunblade.gif'),
      S('Meridell Gardens Stamp','sta_meridellgardens.gif'),
      S('Petpet Growth Syrup Stamp','sta_growth_syrup.gif'),
      S('Zafara Princess Stamp','sta_zafara_princess.gif'),
      S('Gallion Stamp','sta_gallion.gif'),
      S('Quiggle Scout Stamp','sta_quiggle_scout.gif'),
      S('Blugthak Stamp','sta_bfm_blugthak.gif'),
      S('Castle Defender Stamp','sta_bfm_defender.gif'),
      S('Usul-in-Waiting Stamp','sta_bfm_usul.gif'),
      S('Blumaroo Court Jester Stamp','sta_bfm_jester.gif'),
      S('King Skarl Plushie Stamp','sta_bfm_skarlplush.gif'),
      S('Nova Storm Stamp','sta_bfm_nova.gif'),
      S('105 Castle Secrets Stamp','sta_bfm_secrets.gif'),
      S('Exploding Acorns Stamp','sta_bfm_acorns.gif'),
      S('Zafara Double Agent Stamp','sta_bfm_zafara_agent.gif'),
      S('Battle Uni Stamp','sta_bfm_battle_uni.gif'),
      S('Court Dancer Stamp','sta_bfm_court_dancer.gif'),
      S('Hadrak Stamp','sta_bfm_hadrak.gif'),
      S('Morguss Stamp','sta_morguss.gif'),
      S('Meerca Spy Stamp','sta_meerca_spy.gif'),
      S('The Great Battle Stamp','sta_great_battle.gif'),
      S('Lord Kass Stamp','sta_kass.gif'),
      S('The Three Stamp','sta_three.gif'),
    ],

    // Page 13: NeoQuest II
    13: [
      S('Trestin Stamp','sta_nq2_trestin.gif'),
      S('Librarian Stamp','sta_nq2_librarian.gif'),
      S('Rohanes Mother Stamp','sta_nq2_rohanes_mother.gif'),
      S('Temple of the Sky Stamp','sta_nq2_temple.gif'),
      S('Hubrid Noxs Mountain Fortress Stamp','sta_nq2_hubrid_fortress.gif'),
      S('Neoquest II Logo Stamp','sta_nq2_logo.gif'),
      S('Devilpuss Stamp','sta_nq2_devilpuss.gif'),
      S('Celestial Talisman Stamp','sta_nq2_talisman.gif'),
      S('Slime Titan Stamp','sta_nq2slimemonster.gif'),
      S('Kolvars Stamp','sta_nq2spyder.gif'),
      S('Rampaging Grundonoil Stamp','sta_nq2grundonoil.gif'),
      S('Northern Watch Tower Stamp','sta_neoquest2_ntower.gif'),
      S('Lost City of Phorofor Stamp','sta_neoquest2_phorofor.gif'),
      S('Shadow Gulch Stamp','sta_neoquest2_gultch.gif'),
      S('Von Roos Castle Stamp','sta_neoquest2_vonroo.gif'),
      S('Velm Stamp','sta_nq_velm.gif'),
      S('Talinia Stamp','sta_nq_talinia.gif'),
      S('Rohane Stamp','sta_nq_rohane.gif'),
      S('Mipsy Stamp','sta_nq_mipsy.gif'),
      S('Sword Of Apocalypse Stamp','sta_sword_of_apocalypse.gif'),
      S('Neoquest II Esophagor Stamp','sta_nq2_esophagor.gif'),
      S('Scuzzy Stamp','sta_nq2_scuzzy.gif'),
      S('Anubits Stamp','sta_nq2_anubits.gif'),
      S('Ramtor Stamp','sta_nq2_ramtor.gif'),
      S('Terask Stamp','sta_nq2_terask.gif'),
    ],

    // Page 14: Other
    14: [
      S('Golden Coco Stamp','sta_coconut_golden.gif'),
      S('Dice-A-Roo Stamp','sta_dicearoo.gif'),
      S('Lutari Uni Stamp','sta_lut_uni.gif'),
      S('Commemorative Defenders Stamp #1','sta_defenders_kacheek.gif'),
      S('Destruct-O-Match Stamp','sta_destructo.gif'),
      S('Commemorative Defenders Stamp #2','sta_defenders_wocky.gif'),
      S('Grand Theft Ummagine Stamp','sta_grandtheft.gif'),
      S('Shenkuu Bridge Stamp','sta_shenkuubridge.gif'),
      S('Suteks Tomb Stamp','sta_sutekstomb.gif'),
      S('Attack of the Slorgs Stamp','sta_attack_slorgs.gif'),
      S('Pile of Dung Stamp','sta_pile_of_dung.gif'),
      S('Faerie Bubbles Stamp','sta_faerie_bubbles.gif'),
      S('Commemorative Defenders Stamp #3','sta_defenders_korbat.gif'),
      S('Happy Lutari Stamp','sta_lut_lutari.gif'),
      S('Bottled Faerie Stamp','sta_other_bottledfaerie.gif'),
      S('Mystery Island Travel Stamp','stamp_travel_jubjub.gif'),
      S('Shenkuu Mask Stamp','sta_shenkuumask.gif'),
      S('Hot Dog Hero Stamp','sta_hotdoghero.gif'),
      S('Rainbow Pteri Feather Stamp','sta_holo_rainbowpterifeather.gif'),
      S('Commemorative Defenders Stamp #4','sta_defenders_scorchio.gif'),
      S('Altador Travel Stamp','stamp_travel_altador.gif'),
      S('Gold Mote Stamp','sta_other_goldmote.gif'),
      S('Count Von Roo Plushie Stamp','sta_other_vonrooplush.gif'),
      S('Ready to Roll Stamp','sta_readytoroll.gif'),
      S('Lab Ray Stamp','sta_other_labray.gif'),
    ],

    // Page 15: Space Station Coins
    15: [
      S('Grundo Veggieballs Coin','coi_spa_veggieballs.gif'),
      S('Grobleen Salad Coin','coi_spa_grobleen.gif'),
      S('Cosmic Cheese Stars Coin','coi_spa_cosmic.gif'),
      S('Roast Gargapple Coin','coi_spa_gargapple.gif'),
      S('Zoomik Coin','coi_spa_zoomik.gif'),
      S('Vacumatic 9000 Coin','coi_spa_vacumatic.gif'),
      S('N-4 Information Retrieval Bot Coin','coi_spa_n4info.gif'),
      S('GX-4 Oscillabot Coin','coi_spa_oscillabot.gif'),
      S('Gargaroxs Recipe Book Coin','coi_space_recipes.gif'),
      S('Gormball Coin','coi_space_gormball.gif'),
      S('Electro Shield Coin','coi_space_electroshield.gif'),
      S('H4000 Helmet Coin','coi_space_helmet.gif'),
      S('Grundo Warehouse Coin','coi_spa_warehouse.gif'),
      S('Adopt A Grundo Coin','coi_spa_adoptgrundo.gif'),
      S('Evil Fuzzle Coin','coi_spa_evilfuzzle.gif'),
      S('Splat A Sloth Coin','coi_spa_splatsloth.gif'),
      S('Astral Blade Coin','coi_astral_blade.gif'),
      S('Lever of Doom Coin','coi_leverofdoom.gif'),
      S('Super Nova Coin','coi_super_nova.gif'),
      S('Mallow Coin','coi_mallow_grundo.gif'),
      S('Bzzt Blaster Coin','coi_space_bzztblaster.gif'),
      S('Gorix and Cylara Coin','coi_space_gorixcylara.gif'),
      S('Neopet V2 Coin','coi_space_npv2.gif'),
      S('Smiling Space Faerie Coin','coi_spacefaerie_smile.gif'),
      S('Scowling Sloth Coin','coi_sloth_scowl.gif'),
    ],

    // Page 16: Evil Coconuts
    16: [
      S('Angry Evil Coconut','spo_coconut_1.gif'),
      S('Sinister Evil Coconut','spo_coconut_2.gif'),
      S('Ugly Evil Coconut','spo_coconut_3.gif'),
      S('Screaming Evil Coconut','spo_coconut_4.gif'),
      S('Horned Evil Coconut','spo_coconut_5.gif'),
      S('Infernal Evil Coconut','spo_coconut_6.gif'),
      S('Burning Evil Coconut','spo_coconut_7.gif'),
      S('Mini Evil Coconut','spo_coconut_8.gif'),
      S('Silent Evil Coconut','spo_coconut_9.gif'),
      S('Monstrous Evil Coconut','spo_coconut_10.gif'),
      S('Tusked Evil Coconut','spo_coconut_11.gif'),
      S('Hairy Evil Coconut','spo_coconut_12.gif'),
      S('Painted Evil Coconut','spo_coconut_13.gif'),
      S('Stitched Evil Coconut','spo_coconut_14.gif'),
      S('Wailing Evil Coconut','spo_coconut_18.gif'),
      S('Light Brown Evil Coconut','spo_coconut_17.gif'),
      S('Damaged Evil Coconut','spo_coconut_23.gif'),
      S('Flaming Evil Coconut','spo_coconut_16.gif'),
      S('Seasonal Evil Coconut','spo_coconut_xmas.gif'),
      S('One Eyed Evil Coconut','spo_coconut_19.gif'),
      S('Vicious Evil Coconut','spo_coconut_20.gif'),
      S('Moaning Evil Coconut','spo_coconut_21.gif'),
      S('Sliced Evil Coconut','spo_coconut_24.gif'),
      S('Scorched Evil Coconut','spo_coconut_15.gif'),
      S('Golden Evil Coconut','spo_coconut_25.gif'),
    ],

    // Page 17: Sea Shells
    17: [
      S('Green Clam Shell','she_giantclam.gif'),
      S('Purple Scallop Shell','she_scallop2.gif'),
      S('Glossy Blue Shell','she_scallop1.gif'),
      S('Green Smooth Shell','she_snail.gif'),
      S('Tangerine Trumpet Shell','she_trumpet.gif'),
      S('Brown Spotted Shell','she_dwivitt.gif'),
      S('Rainbow Coloured Shell','she_candycane.gif'),
      S('Spiky Shell','she_shell_spiky.gif'),
      S('Crimson Spotted Shell','she_conch1.gif'),
      S('Camouflage Scallop Shell','she_shell_camo.gif'),
      S('Pink Curly Shell','she_chamber.gif'),
      S('Shiny Purple Cowry Shell','she_purple_tortoisecowry.gif'),
      S('Blue Spiral Seashell','she_spiral1.gif'),
      S('Faerie Wings Shell','she_faeriewings.gif'),
      S('Spiky Orange Murex Shell','she_orange_murex.gif'),
      S('Sparkly Green Scallop Shell','she_green_lionspaw.gif'),
      S('Dazzling Blue Mussel Shell','she_blue_mussel.gif'),
      S('Deep Seashell','she_glow_bright.gif'),
      S('Purple Spiral Shell','she_pinkrope.gif'),
      S('Blue and Gold Tube Shell','she_shell_bluetube.gif'),
      S('Tiny Golden Shell','she_shell_tiny.gif'),
      S('Matching Pastel Shells','she_clams.gif'),
      S('Royal Orange Cowry Shell','she_orangulous.gif'),
      S('Purple Twirly Shell','she_purple_twirl.gif'),
      S('Golden Shell','she_goldback.gif'),
    ],

    // Page 18: Maraquan
    18: [
      S('Maractite Dagger Stamp','sta_maracititedagger.gif'),
      S('Piraket Stamp','sta_piraket.gif'),
      S('Seaweed Necklace Stamp','sta_seaweednecklace.gif'),
      S('Petty Crewmate Stamp','sta_wave1pirate.gif'),
      S('Maraquan Defenders Stamp','sta_mar_3maraquan.gif'),
      S('Pirate Attack Stamp','sta_mar_4pirate.gif'),
      S('Goregas Stamp','sta_mar_goregas.gif'),
      S('The Black Pawkeet Stamp','sta_mar_pawkeet.gif'),
      S('Scurvy Island Stamp','sta_mar_scurvyisland.gif'),
      S('New Maraqua Stamp','sta_mar_newmaraqua.gif'),
      S('Pirate Troops Stamp','sta_mar_pirates2.gif'),
      S('Maraquan Troops Stamp','sta_mar_maraquans2.gif'),
      S('Chasm Beast Stamp','stamp_chasmbeast.gif'),
      S('The Drenched Stamp','stamp_drenched.gif'),
      S('Maraquan Charger Stamp','stamp_maraquawave_3.gif'),
      S('Maraquan Blade Specialist Stamp','stamp_maraquawave_2.gif'),
      S('Garin To The Rescue Stamp','sta_mar_wave4.gif'),
      S('Caylis Stamp','sta_mar_caylis.gif'),
      S('Swordsmaster Talek Stamp','sta_mar_talek.gif'),
      S('The Revenge Stamp','sta_mar_revenge.gif'),
      S('Jacques Stamp','sta_mar_jacques.gif'),
      S('Garin Stamp','sta_mar_garin.gif'),
      S('Isca Stamp','sta_mar_isca.gif'),
      S('Captain Scarblade Stamp','sta_mar_scarblade.gif'),
      S('King Kelpbeard Stamp','sta_mar_kelpbeard.gif'),
    ],

    // Page 19: Altador
    19: [
      S('Siyana Stamp','sta_altador_siyana.gif'),
      S('First Edition Altador Petpet Stamp','sta_altador_petpet1.gif'),
      S('Fauna Stamp','sta_altador_fauna.gif'),
      S('Jerdana Stamp','sta_altador_jerdana.gif'),
      S('The Wave Stamp','sta_alt_constellation.gif'),
      S('Marak Stamp','sta_altador_marak.gif'),
      S('Altadorian Farmer Stamp','sta_alt_moehogfarmer.gif'),
      S('Gordos Stamp','sta_altador_gordos.gif'),
      S('Psellia Stamp','sta_altador_psellia.gif'),
      S('Second Edition Altador Petpet Stamp','sta_altador_petpet2.gif'),
      S('Perfectly Flat Rock Stamp','sta_alt_perfectlyflatrock.gif'),
      S('Kelland Stamp','sta_altador_kelland.gif'),
      S('Altador Food Stamp','sta_altador_food.gif'),
      S('Florin Stamp','sta_altador_florin.gif'),
      S('Astronomy Club Stamp','sta_alt_astroclub.gif'),
      S('Finneus Stamp','sta_alt_finneus.gif'),
      S('Altador Magic Stamp','sta_altador_magic.gif'),
      S('The Sleeper Constellation Stamp','sta_alt_sleeper.gif'),
      S('Torakor Stamp','sta_altador_torakor.gif'),
      S('Angry Janitor Stamp','sta_alt_janitor.gif'),
      S('Darkest Faerie Stamp','sta_altador_darkfaerie.gif'),
      S('Sasha Stamp','sta_altador_sasha.gif'),
      S('Yooyu Celebration Stamp','altcp2_sta_yooyuball.gif'),
      S('King Altador Stamp','sta_altador_kingaltador.gif'),
      S('Altador Colosseum Stamp','altcp_colusseum_stamp.gif'),
    ],

    // Page 20: Shenkuu
    20: [
      S('Shenkuu City Stamp','sta_shenku.gif'),
      S('Kentari Stamp','sta_kentarifly.gif'),
      S('Negg Noodles Stamp','sta_neggnoodles.gif'),
      S('Linae Stamp','sta_linae.gif'),
      S('Shenkuu Lunar Temple Stamp','sta_shenkuu.gif'),
      S('Orange Draik Stamp','sta_orange_draik.gif'),
      S('Captain Tuan Stamp','sta_captain.gif'),
      S('Anshu Stamp','sta_ancient_ruki.gif'),
      S('Enchanted Pudao Stamp','sta_shen_pudao.gif'),
      S('Kazeriu Stamp','sta_kazeriu.gif'),
      S('Bonju Stamp','sta_bonju.gif'),
      S('Pineapple Dessert Stamp','sta_pinapple_dessert.gif'),
      S('Cyodrakes Gaze Logo Stamp','sta_cyodrake.gif'),
      S('Kou-Jong Tile Stamp','sta_shen_koujong.gif'),
      S('Kentari Spyglass Stamp','sta_kentari.gif'),
      S('Hoban Stamp','sta_hoban.gif'),
      S('Thoughtful Linae Stamp','sta_linaedoubt.gif'),
      S('Orrin Stamp','sta_shen_exoticfoods.gif'),
      S('Shumi Telescope Stamp','sta_shumitelescope.gif'),
      S('Biyako Stamp','sta_white_kougra.gif'),
      S('The Cyodrakes Gaze Stamp','sta_ship.gif'),
      S('Anshu Fishing Stamp','sta_anshu.gif'),
      S('Wise Gnorbu Stamp','sta_shen_wisegnorbu.gif'),
      S('Quilin Stamp','sta_quilin.gif'),
      S('Shenkuu Stamp','sta_shenkustamp.gif'),
    ],

    // Page 21: Charms
    21: [
      S('Nimmo Gnome Collectable Charm','zip_gnome_nimmodreaming.gif'),
      S('Chia Gnome Collectable Charm','zip_gnome_redchia.gif'),
      S('Yellow PaintBrush Collectable Charm','zip_pb_yellow.gif'),
      S('Bika Collectable Charm','toy_bika_charm.gif'),
      S('Chomby Gnome Collectable Charm','zip_gnome_yellowchomby.gif'),
      S('Snowager Collectable Charm','toy_snowager_charm.gif'),
      S('Green PaintBrush Collectable Charm','zip_pb_green.gif'),
      S('Flower Trumpet Collectable Charm','toy_flowertrumpet_charm.gif'),
      S('Tagobo Potion Collectable Charm','toy_tagobo_potion_charm.gif'),
      S('Bori Gnome Collectable Charm','zip_gnome_borileaf.gif'),
      S('Glyme Collectable Charm','toy_glyme_charm.gif'),
      S('Faerie Techo Plushie Collectable Charm','toy_techo_faerieplu_charm.gif'),
      S('Schnelly Collectable Charm','toy_schnelly_charm.gif'),
      S('Red PaintBrush Collectable Charm','zip_pb_red.gif'),
      S('Pinchit Collectable Charm','toy_pinchit_charm.gif'),
      S('Faerie Buzz Plushie Collectable Charm','toy_buzz_faerieplu_charm.gif'),
      S('Tigerfruit Collectable Charm','toy_tigerfruit_charm.gif'),
      S('Skarl Collectable Charm','toy_skarl_charm.gif'),
      S('Blue PaintBrush Collectable Charm','zip_pb_blue.gif'),
      S('Festival Negg Collectable Charm','toy_fony14_festival_negg_cc.gif'),
      S('Cyodrake Collectable Charm','toy_cyodrake_collect_charm.gif'),
      S('Gallion Collectable Charm','toy_gallion_collect_charm.gif'),
      S('Techo Statue Collectable Charm','toy_techo_statue_charm.gif'),
      S('Taiko Standing Drum Collectable Charm','toy_taikostandingdrum_charm.gif'),
      S('Elephante Lamp Collectable Charm','toy_elephante_lamp_charm.gif'),
    ],

    // Page 22: Other II
    22: [
      S('Veggie Pizza Stamp','sta_other_veggiepizza.gif'),
      S('Plesio Stamp','sta_plesio_stamp.gif'),
      S('Hannah Stamp','sta_hannah.gif'),
      S('Shenkuu Draik Stamp','sta_shenkuudraik.gif'),
      S('Altador Cup IX Commemorative Stamp','sta_ac2014_alupeime.gif'),
      S('3D Camp AAA Stamp','sta_ddy15_3dcampaaasta.gif'),
      S('Mutant Techo Plushie Stamp','sta_techo_mutantplushie.gif'),
      S('Fruit Bomb Stamp','sta_other_fruitbomb.gif'),
      S('Altador Cup VIII Commemorative Stamp','sta_acy15vii_acviiicomstamp.gif'),
      S('Underwater Chef Stamp','sta_underwater_chef.gif'),
      S('Mysterious Obelisk Stamp','sta_tyweof2013_myobalstmp.gif'),
      S('Halloween Ona Stamp','sta_halloween_ona.gif'),
      S('Threelegs vs. Techo Master Stamp','sta_gmc_threevstechm.gif'),
      S('Games Master Challenge Stamp','sta_gmc_challenge.gif'),
      S('Tasu Stamp','sta_other_tasu.gif'),
      S('Plushie Slorg Stamp','sta_plushie_slorg.gif'),
      S('Charms Stamp','sta_other_charms.gif'),
      S('Altador Cup VII Commemorative Stamp','sta_acy14vii_comm_acvii.gif'),
      S('AAA vs. Abigail Stamp','sta_ddy14_aaavsabistamp.gif'),
      S('Shenkuu Helmet Stamp','sta_shenkuuhelmet.gif'),
      S('Altador Cup V Commemorative Stamp','sta_altcp_comm_acv.gif'),
      S('Captain of the Guard Stamp','sta_captainguardbrynn.gif'),
      S('Geraptiku Stamp','sta_geraptiku.gif'),
      S('Altador Cup VI Commemorative Stamp','sta_altcp_comm_acvi.gif'),
      S('Brains vs. Brawn Stamp','sta_gmc_grainvbrawn.gif'),
    ],

    // Page 23: Faerieland
    23: [
      S('Library Faerie Stamp','sta_library_faerie.gif'),
      S('Captain of Fyoras Guards Stamp','sta_fyoras_guards.gif'),
      S('Healing Springs Stamp','sta_faerie_statue.gif'),
      S('Faerie Techo Plushie Stamp','sta_techo_faerieplushie.gif'),
      S('The Discarded Magical Blue Grundo Plushie of Prosperity Stamp','sta_tdmbgpop.gif'),
      S('Delina Stamp','sta_faerie_delina.gif'),
      S('Ruins of Faerieland Stamp','sta_faerieland_ruins.gif'),
      S('Faerieland Petpet Shopkeeper Stamp','sta_faerie_petpetshop.gif'),
      S('Faerie City Stamp','sta_faerie_castle.gif'),
      S('Faerieland Justice Stamp','sta_faerieland_justice.gif'),
      S('Snowglobe Faerie Stamp','sta_faerie_snow.gif'),
      S('Faerie Foods Stamp','sta_faerie_foods.gif'),
      S('Faerie Furniture Shopkeeper Stamp','sta_faerie_furniture.gif'),
      S('Hubrid Nox Commemorative Stamp','sta_commem_hubrid_nox.gif'),
      S('Fountain Faerie Stamp','sta_rainbow_faerie.gif'),
      S('Fyora Faerie Doll Stamp','sta_fyora_faerie_doll.gif'),
      S('Destruction of Faerieland Stamp','sta_faerieland_destruct.gif'),
      S('Dark Faerie Stamp','sta_faerie_dark.gif'),
      S('Faerie Slorg Stamp','sta_faerie_slorg.gif'),
      S('Fyoras Castle Stamp','sta_faerieland_castle.gif'),
      S('Aethia Stamp','sta_faerie_aethia.gif'),
      S('Wheel of Excitement Stamp','sta_stw_wheelofexcitement.gif'),
      S('Faerie Caverns Stamp','sta_faerie_caverns.gif'),
      S('Jhudoras Cloud Stamp','sta_jhudora_castle.gif'),
      S('Queen Fyora Stamp','sta_queen_fyora.gif'),
    ],

    // Page 24: Scarabs
    24: [
      S('Basic Yellow Collectable Scarab','coi_scarab_yellowbas.gif'),
      S('Polkadot Collectable Scarab','coi_scarab_polkadot.gif'),
      S('Orange Spotted Collectable Scarab','coi_scarab_orangespotted.gif'),
      S('Common Desert Collectable Scarab','coi_desertscarab_slim.gif'),
      S('Bushy Antennae Collectable Scarab','coi_scarab_fancyant.gif'),
      S('Striped Blue Collectable Scarab','coi_striblu_scarabs.gif'),
      S('Basic Fringed Collectable Scarab','coi_scarab_4.gif'),
      S('Flashy Winged Collectable Scarab','coi_scarab_flashywinged.gif'),
      S('Large Black and White Collectable Scarab','coi_scarab_blacknwhite.gif'),
      S('Simple Red Collectable Scarab','coi_red_scarabs.gif'),
      S('Long Headed Collectable Scarab','coi_scarab_longhead.gif'),
      S('Day and Night Collectable Scarab','coi_gmc2013_daynightscar.gif'),
      S('Purple Collectable Scarab','coi_scarab_purple.gif'),
      S('Speckled Collectable Scarab','coi_scarab_speckled.gif'),
      S('Uncommon Blue Collectable Scarab','coi_scarab_3.gif'),
      S('Horned Collectable Scarab','coi_scarab_horned.gif'),
      S('Greater Green Collectable Scarab','coi_desertscarab_green.gif'),
      S('Rainbow Collectable Scarab','coi_scarab_rainbow.gif'),
      S('Dazzling Verdant Collectable Scarab','coi_verdant_scarab.gif'),
      S('Black and Yellow Collectable Scarab','coi_scarab_blackandyellow.gif'),
      S('Spotted Red Collectable Scarab','coi_dotted_scarabs.gif'),
      S('Greater Yellow Collectable Scarab','coi_scarab_yellowgre.gif'),
      S('Sparkleback Collectable Scarab','coi_scarab_sparkleb.gif'),
      S('Spotted Blue Collectable Scarab','coi_spotblu_scarabs.gif'),
      S('Large Black Collectable Scarab','coi_large_black_scarab.gif'),
    ],

    // Page 25: Moltara
    25: [
      S('Entrance to Moltara Stamp','sta_moltaraentrance.gif'),
      S('Monty McTaggart Stamp','st_mctaggart_monty.gif'),
      null, null,
      S('The Arcanium Stamp','sta_thearcanium.gif'),
      S('Magma Pool Stamp','sta_moltara_magmapool.gif'),
      S('Magma Pool Guard Stamp','sta_magpool_guard.gif'),
      null,
      S('Molten Morsels Stamp','sta_molten_morsels.gif'),
      null, null,
      S('Mayor of Moltara Stamp','sta_moltara_mayor.gif'),
      null, null, null,
      S('Cogs Togs Stamp','sta_cogs_togs.gif'),
      S('Petpetorium Stamp','st_petpetorium.gif'),
      S('Tangor Stamp','sta_tangor.gif'),
      S('Moltara Town Hall Stamp','sta_moltara_townhall.gif'),
      S('Abandoned Water Tower Stamp','sta_reu2014_abanwattowstaalb.gif'),
      S('Lampwyck Stamp','sta_lampwyck.gif'),
      null,
      S('Igneots Cavern Stamp','sta_moltara_igneot.gif'),
      S('Lava Monster Stamp','sta_lava_monster.gif'),
      S('Igneot Stamp','sta_igneot.gif'),
    ],

    // Page 26: Maractite Coins
    26: [
      S('Squared Maractite Coin','coi_maractite_squared.gif'),
      S('Half Maractite Coin','coi_maractite_half.gif'),
      S('Triangular Maractite Coin','coi_maractite_triangular.gif'),
      S('Maractite Koi Maractite Coin','coi_maraquan_koi.gif'),
      S('Seaweed Design Maractite Coin','coi_maractite_seaweed.gif'),
      S('Deformed Maractite Coin','coi_dot_maractite.gif'),
      S('Dual Tone Maractite Coin','coi_maractite_dual_tone.gif'),
      S('Maractite Waves Coin','coi_maractite_waves.gif'),
      S('Worn Maractite Coin','coi_maractite_worn.gif'),
      S('Simple Maractite Coin','coin_koi_maractite.gif'),
      S('Maraquan Kau Maractite Coin','coi_maraquan_kau.gif'),
      S('Runed Maractite Coin','coi_maractite_runed.gif'),
      S('Isca Maractite Coin','coin_isca.gif'),
      S('Rusty Sloth Clone Maractite Coin','sea_rusty_clone_maractite_coin.gif'),
      null,
      S('Ancient Seaweed Maractite Coin','coi_maractite_seaweaweed.gif'),
      null,
      S('Maraquan Skeith Maractite Coin','coi_maraquan_skeith.gif'),
      S('Maraquan Draik Maractite Coin','coi_maractite_draik_mara.gif'),
      S('Large Maractite Coin','coi_maractite_large.gif'),
      null,
      S('Streaked Maractite Coin','coi_maractite_streaked.gif'),
      S('Round Maractite Coin','coi_maractite_round.gif'),
      S('Ancient Peophin Maractite Coin','coi_maractite_ancient_peo.gif'),
      S('Floral Maractite Coin','coi_maractite_floral.gif'),
    ],

    // Page 27: Qasala
    27: [
      S('Words of Antiquity Stamp','sta_antiquity_words.gif'),
      S('Qasalan Delights Stamp','sta_delight_qasalan.gif'),
      S('Ancient Contract Stamp','sta_ancient_contract.gif'),
      S('Mystical Surroundings Stamp','wea_y18gmc_sta_qasala_mystical.gif'),
      S('Nabile & Tomos Stamp','sta_nabile_tomos.gif'),
      S('Qasalan Coffee Set Stamp','sta_qasalan_coffeeset.gif'),
      S('Horace Stamp','st_horace.gif'),
      S('Siliclast Stamp','sta_siliclast.gif'),
      S('Qasalan Tablet Stamp','sta_qasalan_tablet.gif'),
      S('Trapped Tomos Stamp','sta_trapped_tomos.gif'),
      S('Ruins of Qasala Stamp','sta_desert_qasalaruin.gif'),
      S('Qasalan Mummy Stamp','sta_mummy_qasalan.gif'),
      S('The Ruins of Thanyros Stamp','stamp_tge_ruinsthan.gif'),
      S('Scorchio Mummy Stamp','sta_ld_scorch_mummy.gif'),
      S('Desert Arms Stamp','sta_desert_armsshop.gif'),
      S('Bledynn Stamp','sta_bledynn.gif'),
      S('Lupe Shopkeeper Stamp','sta_qasala_lupe_shop.gif'),
      S('Razul Stamp','sta_ld_razul.gif'),
      S('Dark Qasala Stamp','sta_dark_qasala.gif'),
      S('Scordrax Stamp','sta_scordrax.gif'),
      S('Tomos Stamp','sta_tomos.gif'),
      S('Nabile Stamp','sta_nabile.gif'),
      S('Nightsteed Stamp','sta_nightsteed.gif'),
      S('King Jazan Stamp','sta_king_jazan.gif'),
      S('Wheel of Extravagance Stamp','sta_wheel_of_extravagance.gif'),
    ],

    // Page 28: Treasures of the Deep
    28: [
      S('Circlet of the Deep','she_circlet_thedeep.gif'),
      S('Shell Comb','gif_shell_groom.gif'),
      S('Golden Koi of the Deep','she_koi_thedeep.gif'),
      S('Tiara of the Deep','she_tiara_thedeep.gif'),
      S('Shell Clutch','gif_shell_clasp.gif'),
      S('Siren Harp of the Deep','she_siren_harp.gif'),
      S('Hair Clip of the Deep','she_hairclip_thedeep.gif'),
      null,
      S('Hairpin of the Deep','she_thedeep_hairpin.gif'),
      S('Bangles of the Deep','she_bangles_thedeep.gif'),
      null,
      S('Brilliant Negg Crown','she_fony15_brilliantcrown.gif'),
      S('Armlet of the Deep','she_armlet_thedeep.gif'),
      S('Diadem of the Deep','she_diadem_thedeep.gif'),
      null,
      S('Enameled Peophin Brooch of the Deep','she_peobrooch_thedeep.gif'),
      S('Coronet of the Deep','she_coronet_thedeep.gif'),
      null, null,
      S('Earrings of the Deep','she_earrings_thedeep.gif'),
      S('Exquisite Peophin Ring of the Deep','she_peoring_thedeep.gif'),
      S('Necklace of the Deep','she_necklace_thedeep.gif'),
      null,
      S('Anklet of the Deep','she_anklet_thedeep.gif'),
      S('Choker of the Deep','she_thedeep_choker.gif'),
    ],

    // Page 29: Krawk Island
    29: [
      S('Krawk Island Governor Stamp','sta_kwark_island.gif'),
      S('Riches of Krawk Island Stamp','sta_krawkisle_riches.gif'),
      S('Mellow Marauders Plushie Stamp','mellow-marauders-plushie.gif'),
      S('Drooling Quadrapus Stamp','sta_quadrapus_drool.gif'),
      S('Petpet Cannonball Stamp','sta_petpet_cannonball.gif'),
      S('Captain Bloodhook Stamp','stamp_capt_bloodhook.gif'),
      S('The Lighthouse Stamp','sta_lighthouse.gif'),
      S('Buried Treasure Stamp','sta_krawk_island.gif'),
      S('Bug Eye McGee Stamp','sta_mcgee_bugeye.gif'),
      S('Docked Ship Stamp','sta_docked_ship.gif'),
      S('Smugglers Cove Stamp','sta_smugglers_cove.gif'),
      S('Feldon Dinksky Collibridge Stamp','stamp_feldon_dinksy.gif'),
      S('Fred the Tuskaninny Sailor Stamp','sta_tuskaninny_sailor.gif'),
      S('Benny the Blade Stamp','stamp_benny_the_blade.gif'),
      S('Dubloon-O-Matic Stamp','stamp_dubloon_o_matic.gif'),
      S('Barf Boat Stamp','sta_ddy21_barf_boat_stamp.gif'),
      S('Dorak Stamp','sta_dorak.gif'),
      S('The Krawken Stamp','sta_krawken.gif'),
      S('The Academy Stamp','sta_academy.gif'),
      S('Forgotten Shore Stamp','sta_forgotten_shore.gif'),
      S('Capn Threelegs Stamp','sta_capn_threelegs.gif'),
      S('Golden Dubloon Stamp','sta_dubloon_golden.gif'),
      S('Limited Edition Scurvy Island Stamp','sta_y16haltot_scurvisle.gif'),
      S('Grimtooth Stamp','sta_grimtooth.gif'),
      S('Governor Mansion Stamp','sta_governormansion.gif'),
    ],

    // Page 30: Neovia
    30: [
      S('Young Sophie Stamp','sta_young_sophie.gif'),
      S('Rusty Door Stamp','sta_rustydoor.gif'),
      S('Crumpetmonger Stamp','sta_crumpetmonger.gif'),
      S('Hilda the Hedgewitch Stamp','st_hilda_hedgewitch.gif'),
      S('Neovia Stamp','sta_land_neovia.gif'),
      S('Guard Zomutt Stamp','sta_guardzomutt.gif'),
      null,
      S('Neovian Printing Press Shopkeeper Stamp','sta_printing_press.gif'),
      S('Family Portrait Stamp','sta_family_portrait.gif'),
      S('Moloch Stamp','stamp_moloch.gif'),
      S('Orion Stamp','sta_orion.gif'),
      S('The Crumpetmonger Shop Stamp','sta_y20haltot_neovianshop.gif'),
      S('Spirit of Slumber Stamp','sta_spirit_slumber.gif'),
      S('Teatime in Neovia Stamp','fon_sta_teatime_in_neovia.gif'),
      S('Oscar Stamp','st_oscar.gif'),
      S('Sentient Headstones Stamp','sta_headstone_sentient.gif'),
      S('RIP Lucy Stamp','sta_rip_lucy.gif'),
      null,
      S('Mr. Krawley Stamp','sta_krawley_stamp.gif'),
      S('Dark Ilere Stamp','sta_dark_illere.gif'),
      S('Grave Danger Petpet Stamp','stamp_grave-danger-petpet.gif'),
      null, null, null,
      S('Grave Danger Stamp','sta_gd_grave_danger.gif'),
    ],

    // Page 31: Charms II
    31: [
      S('Space Faerie Kari Charm','fon_spacefaeriekari_charm.gif'),
      S('Imposter Apple Collectable Charm','toy_imp_apple_charm.gif'),
      S('Detective Kari Charm','fon_charm_det_kari.gif'),
      S('Voided Lost Desert Amulet','ci0d2n9ef0.gif'),
      S('Neopets 24th Cake Charm','y24_cake_charm.gif'),
      S('Astronaut Kari Charm','fon_astronautkari_charm.gif'),
      S('Princess Terrana Collectable Charm','sta_gnorbu_charm.gif'),
      S('Moon Rock Albert Collectable Charm','sta_albert_moonrock.gif'),
      S('AAA Collectable Charm','sta_aaa_collectable.gif'),
      S('Chia Clown Collectible Charm','sta_ddy21_chiaclown_charm.gif'),
      S('Zaira Charm','8a98809bbb.gif'),
      S('Hagan Collectable Charm','toy_hagan_charm.gif'),
      S('Recovered Shoyru Collectable Charm','sta_twr_shoyrucollcharm.gif'),
      S('Negg-Gazer Charm','charm_negggazer.gif'),
      S('Malum Collectable Charm','twr_sta_malum_collcharm.gif'),
      S('Recovered Jetsam Collectable Charm','sta_twr_recoveredjetsam.gif'),
      S('Recovered Meerca Collectable Charm','sta_twr_recoveredmeerca.gif'),
      S('Fyora Collectable Charm','twr_sta_fyora_charm.gif'),
      S('Wherfy Collectable Charm','toy_wherfy_charm.gif'),
      S('Recovered Skeith Collectable Charm','twr_sta_skeith_collcharm.gif'),
      S('Sloth Collectable Charm','sta_sloth_charm.gif'),
      S('Governor McGill Collectable Charm','toy_y19haltot_mcgill_charm.gif'),
      S('The Darkest Faerie Collectable Charm','twr_sta_tdf_collcharm.gif'),
      S('Baelia Charm','baelia_charm.gif'),
      S('Game Controller Collectable Charm','toy_ddy18_gamecontr_charm.gif'),
    ],

    // Page 32: Mobile Apps (Ghoul Catchers)
    32: [
      S('Official Ghoul Catchers Stamp','sta_gcm_gctriostamp.gif'),
      S('Haunted Brightvale Amulet','coi_gc_amuletobright.gif'),
      S('Haunted Terror Mountain Amulet','coi_gc_amuletotm.gif'),
      S('Haunted Lost Desert Amulet','coi_gc_amuletold.gif'),
      S('Haunted Shenkuu Amulet','coi_gc_amuletsh.gif'),
      S('Haunted Altador Amulet','coi_gc_amuletalt.gif'),
      S('Master of the Tower Stamp','cf8df6792l.gif'),
      S('Haunted Faerieland Amulet','coi_gc_amuletofaerie.gif'),
      S('Varia Stamp','42cb3b8209.gif'),
      S('Tia Stamp','h25bc4b20f.gif'),
      null,
      S('Jorett Stamp','5k309e7a39.gif'),
      S('Aurrick vs Claymaker Stamp','sta_aurrick_claymaker.gif'),
      S('Ascor Stamp','c9f2mk2i62.gif'),
      null, null, null, null, null, null,
      S('Team Dacardia Stamp','sta_team_dacardia.gif'),
      S('New Faerieland Stamp','sta_new_faerieland_home.gif'),
      null,
      S('Ariel Stamp','stamp_ariel.gif'),
      null,
    ],

    // Page 33: Other III
    33: [
      S('Battle Eyrie Stamp','sta_battle_eyrie.gif'),
      S('Mumbo Pango Stamp','sta_mumbo_pango.gif'),
      S('Hanso Stamp','sta_hanso.gif'),
      S('Usuki Doll Stamp','sta_usuki_doll.gif'),
      S('Ruler of the Five Seas Stamp','captain-scarblade.gif'),
      S('Bringer of Night Stamp','sta_night_bringer.gif'),
      S('Easter Treats Stamp','sta_fony18_eastertreats.gif'),
      S('Lady Frostbite Stamp','sta_lady_frostbite.gif'),
      S('AC XIV Commemorative Stamp','sta_acy21_commemorative_stamp.gif'),
      S('Altador Cup XI Commemorative Stamp','sta_acy18_acxicomstamp.gif'),
      S('Hanso and Brynn Stamp','sta_knights_raiders.gif'),
      S('Yiko Stamp','sta_yiko_stamp.gif'),
      S('Lost City Lanes Stamp','sta_lostcity_lanes.gif'),
      S('AC XIII Commemorative Stamp','sta_acy20_acxiiicomstamp.gif'),
      S('Hulking Wraith Stamp','sta_twr_hulkingwraith.gif'),
      S('Altador Cup XII Commemorative Stamp','sta_acy19_acxiicomstamp.gif'),
      S('The Wraith Resurgence Stamp','sta_twrstamp.gif'),
      S('Decorative Negg Stamp','coi_decorative_negg.gif'),
      S('Magax Vs. Nox Stamp','sta_y19gmc_noxvsmagax.gif'),
      S('Spyders Stamp','sta_spyder_stamp.gif'),
      S('Altador Cup X Commemorative Stamp','sta_altador_cup_collectible.gif'),
      S('Taelia Vs. Ember Stamp','sta_y17gmc_taeliavember.gif'),
      S('Fire Breathing Scorchio Stamp','sta_fire_scorchio.gif'),
      S('Preoccupied AAA Stamp','sta_ddy18_preoccupiedaaa.gif'),
      S('Chadley Stamp','sta_ddy19_chadley.gif'),
    ],

    // Page 34: Sea Shells II
    34: [
      S('Star Fish Shell','she_star_fish.gif'),
      null,
      S('Red Lined Shell','she_redlined_shell.gif'),
      null,
      S('Squiggles Shell','she_squiggles.gif'),
      S('Cream Heart Sea Shell','she_shell_heart.gif'),
      null,
      S('Lavender Cowry Shell','she_cauree_shell.gif'),
      S('Brown Striped Murex Shell','she_brown_murex_shell.gif'),
      null, null,
      S('Maractite Seashell','ak2igfcnm3.gif'),
      S('Charybdis Seashell','she_charybdis_seashell.gif'),
      S('So Blue Shell','she_so_blue.gif'),
      null, null, null, null, null, null,
      S('Void Seashell','680f3l02al.gif'),
      null, null, null, null,
    ],

    // Page 35: Neopia Central II
    35: [
      S('Soup Faerie Stamp','sta_advc2019_soupfaerie.gif'),
      S('25th Anniversary Kougra Stamp','cgjl745cli.gif'),
      null,
      S('Overstamped Stamp','a7774ccde3.gif'),
      S('25th Anniversary Aisha Stamp','stamp_25thanni_aisha.gif'),
      S('25th Anniversary Kacheek Stamp','hmac2e9n8f.gif'),
      null,
      S('25th Anniversary Faellie Stamp','9i6j5bal2h.gif'),
      S('Second Hand Stamp','st_secondhand.gif'),
      S('25th Anniversary Acara Stamp','h1l5h55jil.gif'),
      S('Red Shoyru Stamp','stamp_neo_shoyru.gif'),
      S('25th Anniversary Shoyru Stamp','stamp_25thanni_shoyru.gif'),
      S('Neggnapper Stamp','stamp_neggnapper.gif'),
      null, null, null,
      S('25th Anniversary Doglefox Stamp','c83b3b3379.gif'),
      null, null, null, null, null, null, null, null,
    ],

    // Page 36: Tyrannia II
    36: [
      S('Yes-Boy Ice Cream Stamp','sta_tyrannia2_yesboy.gif'),
      S('Pacha Stamp','st_pacha.gif'),
      S('Singed Tyrannian Volcano Stamp','sta_sing_tyr_vol.gif'),
      S('Magnus Stamp','stamp_tyrannian_magnus.gif'),
      S('Tyrannian Fossil Stamp','stamp_tyrannian_fossil.gif'),
      null, null, null, null, null, null, null, null, null, null, null,
      S('Tyrannian Victory Day Stamp','sta_tyrannian_victory_day.gif'),
      null,
      S('Wheel of Monotony Stamp','sta_wheel_monotony.gif'),
      null, null, null, null, null, null,
    ],

    // Page 37: Snowy Valley II
    37: [
      S('Mika Stamp','sta_mika_stamp.gif'),
      null,
      S('Snowball Fight Stamp','sta_snowball_fight.gif'),
      S('Sliding Darblat Stamp','sta_sliding_darblat.gif'),
      S('Reina Stamp','stamp_reina.gif'),
      S('Plump Petpets Stamp','sta_plump_petpets.gif'),
      S('Merry Mistletoe Stamp','st_mistletoe_merry.gif'),
      S('Winter Wonderland Stamp','sta_winter_wonderland.gif'),
      null,
      S('Cybunny on a Cycle Stamp','sta_cybunny_cycle.gif'),
      null, null,
      S('Baby Aisha Stamp','sta_baby_aisha.gif'),
      null,
      S('Snowman Slushie Stamp','sta_snowman_slushie.gif'),
      null, null,
      S('Santa Skarl Stamp','sta_santa_skarl.gif'),
      S('Powtry Stamp','sta_powtry.gif'),
      null,
      S('Kari and Topsi Stamp','sta_kari_topsi.gif'),
      S('Christmas Bruce Stamp','sta_christmas_bruce.gif'),
      S('Holiday King Altador Stamp','sta_holiday_altador.gif'),
      null, null,
    ],

    // Page 38: Evil Coconuts II
    38: [
      S('Sloth Evil Coconut','spo_coconut_sloth.gif'),
      S('Negg Evil Coconut','spo_negg_evil_coconut.gif'),
      null, null, null, null, null, null, null, null, null, null, null, null, null,
      S('Evil Evil Coconut','spo_coconut_evilevil.gif'),
      null, null, null, null,
      S('Ghostly Evil Coconut','spo_y17haltot_coconutghostly.gif'),
      null, null, null, null,
    ],

    // Page 39: Scarabs II
    39: [
      S('Green Patterned Collectable Scarab','coi_scarab_green.gif'),
      S('Yellow and Black Collectable Scarab','coi_scarab_yellowblack.gif'),
      S('Shiny Cocoa Collectable Scarab','coi_scarab_shinycocoa.gif'),
      null, null,
      S('Red Striped Collectable Scarab','coi_scarab_redstripe.gif'),
      null, null, null, null,
      S('Orange Patterned Collectable Scarab','coi_scarab_orangepattern.gif'),
      null, null, null, null, null, null, null, null, null,
      S('Void Collectable Scarab','b9e3c7a052.gif'),
      S('Fiery Golden Collectable Scarab','coi_y18gmc_scarab_fierygold.gif'),
      null,
      S('Mysterious Vibrant Collectable Scarab','coi_acxii_scarab_colspot.gif'),
      null,
    ],

    // Page 40: Coins Part Deux Revenge of Coin
    40: [
      S('Altador Cup X Collectible Gold Coin','gif_altador_cup_gold_coin.gif'),
      S('King Coltzan Coin','coi_king_coltzan.gif'),
      S('Birthday Coin','birthday_coin.gif'),
      S('Coltzans Shrine Coin','coi_coltzans_shrine.gif'),
      S('Negg Coin','3cf37a7ee6.gif'),
      S('Golden Altador Cup Coin','golden_altadorcup_coin.gif'),
      S('Snowager Coin','coi_snowager.gif'),
      S('AAA Coin','spe_ddy21_aaa_coin.gif'),
      null, null,
      S('Gingerbread House Coin','col_gingerbread_house_coin.gif'),
      S('Illusens Coin','2d8772a87f.gif'),
      S('Jhudoras Coin','c0391cbb35.gif'),
      S('Queen Fyora Coin','m5a9b7e18.gif'),
      S('Taelia Coin','coi_taelia.gif'),
      S('Fiendish Formations Coin','coin_twr_fiendish_formations.gif'),
      S('Snowickle Coin','snowickle_coin.gif'),
      null,
      S('Luxinia Coin','916e9hcfb3.gif'),
      S('Void Neocola Token','d4h1p7s9.gif'),
      S('Collectible Abyss Crystal Coin','a9f3k2d1.gif'),
      null,
      S('Void Coin','stamp_voidcoin.gif'),
      null, null,
    ],

    // Page 41: Other IV
    41: [
      S('Champions of Meridell Stamp','sta_champ_ofmeridell.gif'),
      S('Stamp of Spring Charm','stamp_charm.gif'),
      S('Tuskaninny Day Stamp','sta_tuskanniny_day.gif'),
      S('Peaceful Coexistence Stamp','sta_peaceful_coexistence.gif'),
      S('Cancelled Stamp','sta_lack_of_interest_day.gif'),
      S('Reginald Christmas Stamp','stamp_reginald_christmas.gif'),
      S('Lady Blurg Stamp','fon_stamp_ladyblurg.gif'),
      S('Arcade Stamp','sta_8bit_arcade.gif'),
      S('Altador Cup XV Commemorative Stamp','xv_stamp_commemorativeac.gif'),
      S('Rebuilding Dacardia Stamp','cc_rebuilddacar_stamp.gif'),
      S('AC XVI Commemorative Stamp','stamp_commemorat_acxvi.gif'),
      S('Techo Fanatic Stamp','stamp_techofanatic.gif'),
      S('Kiko Carpenter Stamp','sta_y20haltot_kikocarpenter.gif'),
      S('Altador Cup XVII Stamp','stamp_ac_xvii.gif'),
      S('Chairman with Way Too Long a Title Stamp','ac_stamp_chairman.gif'),
      S('Mirsha Grelinek Stamp','ac_stamp_mirsha.gif'),
      S('Altador Cup XVIII Stamp','stamp_ac_xviii.gif'),
      S('Baelia Stamp','sta_baelia.gif'),
      S('Neopets 22nd Birthday Stamp','sta_22_bday.gif'),
      S('Christmas Fir Stamp','stamp_christmas_fir.gif'),
      S('25th Anniversary Celebration Stamp','44f4ea2977.gif'),
      S('Valentine Stamp','stamp_valentine.gif'),
      S('End Voided Stamp','dkld7da7gf.gif'),
      S('Void Tendril Stamp','7k7kk5ii6n.gif'),
      S('AC XIX Commemorative Stamp','stamp_acxix_comm.gif'),
    ],

    // Page 42: Card Collector (no data)
    42: [
      S('Yooyu Trading Card','yooyu_tradiingcard.gif'),
      S('Altador Cup Collectable Card','ac_collectible_card.gif'),
      S('Reina Collectable Card','reina_collectable_card.gif'),
      S('Jelly Chia Goalie Card','card_jellychia_goalie.gif'),
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
    ],

    // Page 43: Virtupets II
    43: [
      S('Stamp of Neopia','stamp_neopia.gif'),
      S('Gruntharxx Stamp','st_gruntharxx.gif'),
      null, null, null, null, null, null, null, null, null, null, null, null,
      S('Space Code Stamp','stamp_space_code.gif'),
      null, null, null, null, null, null, null, null, null, null,
    ],

    // Page 44: Faerieland II
    44: [
      S('Faerie Fragments Baby Tiles Stamp','g6l13af5dc.gif'),
      S('Luxinia Stamp','d3cf0h2ki5.gif'),
      S('Big Bang Varia Stamp','o91c7a532.gif'),
      null,
      S('Fire Faerie Slingshot Stamp','n3d82f14c.gif'),
      S('Jhudora Stamp','stamp_jhudora.gif'),
      null, null, null, null,
      S('Queen Fyora Metallic Stamp','stamp_382.gif'),
      null, null,
      S('Nephrite Stamp','6i56fkfl0a.gif'),
      null, null,
      S('The Darkest Faerie Stamp','stamp_386.gif'),
      null, null,
      S('Blushing Jhudora Stamp','stamp_blushing_jhudora.gif'),
      null, null, null, null, null,
    ],

    // Page 45: Grey
    45: [
      S('Nostalgic Grey Draik Stamp','stamp_grey_draik.gif'),
      S('Grey Kari Charm','fon_greykari_charm.gif'),
      S('Grey Tsunami Coin','8ic7c8374m.gif'),
      S('Sera Nero Stamp','st_sera_nero.gif'),
      S('Vocivus of the Void Stamp','st_vocivus_void.gif'),
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
      S('Terrible Two Stamp','30nia3mf0d.gif'),
      S('Nyx and Ozzy Stamp','st_nyx_ozzy.gif'),
      null, null, null,
    ],

    // Page 46: Plushies (no data)
    46: [
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
    ],

    // Page 47: Other V
    47: [
      S('Cloudy Meridell Stamp','stamp_368.gif'),
      S('Doglefox Fetch Stamp','f2a74kb582.gif'),
      S('Tea Time Stamp','ch61kbg6ih.gif'),
      S('Jerans Defence Stamp','stamp_destruct_lupe2.gif'),
      S('Colouring Book Stamp','08f9a4nmk3.gif'),
      S('Malevolent Being Stamp','st_being_malevolent.gif'),
      S('Cheerleader Usuki Stamp','stamp_neopia_usukicheer.gif'),
      S('Magical Kayla Stamp','stamp_destruct_zafara.gif'),
      S('Cherry Blossom Ixi Stamp','stamp_destruct_ixi.gif'),
      S('Council of Leaders Stamp','stamp_councilleaders.gif'),
      null,
      S('Dr. Landelbrot Stamp','df21ljk2le.gif'),
      S('Swirling Void Stamp','stamp_swirlingvoid.gif'),
      null,
      S('Bank Manager Stamp','stamp_mono.gif'),
      null, null, null, null, null, null, null, null,
      S('The Grey Year Stamp','stamp_acxx_grey_year.gif'),
      null,
    ],

    // Page 48: Business Cards
    48: [
      S('Barely Legible Business Card','gif_wraith_business_card.gif'),
      S('Scored Stone Business Card','gif_scordrax_business_card.gif'),
      S('Monstrous Business Card','7762f5ggj6.gif'),
      S('Knightly Business Card','gif_jeran_business_card.gif'),
      null,
      S('Trampled Business Card','gif_horde_business_card.gif'),
      null, null, null, null, null, null, null, null, null, null, null, null, null, null,
      S('Vocivus the Ceaseless Gormandizer Card','b7m4x9q21.gif'),
      null, null, null, null,
    ],

    // Page 49: Charms III (no data)
    49: [
      null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
      S('Ghostly Varwolf Charm','charm_ghost_varwolf.gif'),
      null,
      S('Doglefox Collectible Charm','st_doglefox_collectible.gif'),
      null, null, null, null,
    ],
  };

  // ─── Inject CSS ─────────────────────────────────────────────────────────────

  NPH.ui.injectCSS('nph-stamp-styles', [
    /* Page-layout sizing (not theming — keep module-local) */
    '#nph-stamp-nav        { max-width:450px; margin:8px auto; }',

    /* Pin the nav to the framework body font. The nav is injected straight
       into td.content (no .nph-ui-body wrapper) and .nph-ui-link sets no
       font-family, so without this the plain page links inherit the Neopets
       host font while the active link's .nph-ui-text-bold swaps to
       MuseoSans-700 — making the "bold" link read smaller and lighter than
       its siblings. Setting the body font here makes regular links 500 and
       the active link a properly heavier, same-size 700. */
    '#nph-stamp-nav { font-family:var(--nph-ui-font-body); }',
    '#nph-stamp-collection { max-width:450px; margin:8px auto; padding:8px 0; }',

    /* Scrollable list container — module-specific height + scrollbar polish */
    '#nph-stamp-list { max-height:180px; overflow-y:auto; overflow-x:hidden; }',
    '#nph-stamp-list::-webkit-scrollbar { width:6px; }',
    '#nph-stamp-list::-webkit-scrollbar-thumb {',
    '  background:var(--nph-ui-border); border-radius:3px;',
    '}',

    /* Ghost stamp image filter (genuinely module-specific) */
    '.nph-stamp-ghost {',
    '  filter:grayscale(1) brightness(1.6) opacity(0.35);',
    '  transition:filter .2s;',
    '}',
    '.nph-stamp-ghost:hover {',
    '  filter:grayscale(1) brightness(1.2) opacity(0.6);',
    '}',
  ].join('\n'));

  // ─── JellyNeo Sync ──────────────────────────────────────────────────────────
  // On-demand only (no polling): a button fetches a single album page from
  // JellyNeo and fills ghost slots for stamps released since this script was
  // last updated. Parsed data is cached in localStorage and re-merged on load so
  // it persists without re-fetching. Merge policy: remote fills null slots only —
  // bundled (known-good) slots are never overwritten, so a bad scrape can't
  // corrupt existing data, only add new placeholders.

  const JN_CACHE_KEY = 'nph:stamp-jn-cache';

  // Updater presence handshake. The "Check JellyNeo" button is only useful when
  // the companion updater userscript is installed, so we keep it hidden until the
  // updater announces itself. Both scripts load at document-idle in an unknown
  // order, so we cover both directions: we broadcast a "hello" (the updater
  // replies "ready"), and we also listen passively in case the updater's startup
  // "ready" broadcast lands after we've already asked.
  let jnUpdaterReady = false;
  // Remembers the last placement request so an updater that announces itself
  // *after* the album has rendered can still drop the button in.
  let jnPlaceCtx = null;

  function jnOnUpdaterReady() {
    if (jnUpdaterReady) return;
    jnUpdaterReady = true;
    // If the album already rendered (and wanted a button), place it now.
    if (jnPlaceCtx) placeJellyNeoButton(jnPlaceCtx.stampTable, jnPlaceCtx.hasGaps);
  }

  function jnStartHandshake() {
    window.addEventListener('nph:gmfetch:ready', jnOnUpdaterReady);
    window.dispatchEvent(new CustomEvent('nph:gmfetch:hello'));
  }

  function jnAlbumUrl(pid) {
    return 'https://www.jellyneo.net/?go=stamps&id=album_listing&album=' + pid;
  }

  function jnLoadCache() {
    try { return JSON.parse(localStorage.getItem(JN_CACHE_KEY)) || {}; }
    catch { return {}; }
  }

  function jnSaveCache(cache) {
    try { localStorage.setItem(JN_CACHE_KEY, JSON.stringify(cache)); }
    catch (e) { /* quota / private mode — non-fatal, the merge already happened */ }
  }

  // Cross-origin GET delegated over string-only DOM events (request id + url
  // out, JSON result back).
  function jnFetch(url) {
    return new Promise(function (resolve, reject) {
      const reqId = 'jn' + Date.now() + '_' + Math.random().toString(36).slice(2);
      let timer = null;

      function onDone(ev) {
        let data;
        try { data = JSON.parse(ev.detail); } catch { return; }
        if (!data || data.id !== reqId) return; // not our request
        window.removeEventListener('nph:gmfetch:done', onDone);
        clearTimeout(timer);
        if (data.ok) resolve(data.body);
        else reject(new Error(data.error || ('HTTP ' + data.status)));
      }

      window.addEventListener('nph:gmfetch:done', onDone);
      timer = setTimeout(function () {
        window.removeEventListener('nph:gmfetch:done', onDone);
        reject(new Error('no response from the JellyNeo updater — is '
          + 'nph-stamp-album-jellyneo-updater.user.js installed and enabled?'));
      }, 25000);

      window.dispatchEvent(new CustomEvent('nph:gmfetch', {
        detail: JSON.stringify({ id: reqId, url: url }),
      }));
    });
  }

  // Parse a JellyNeo album_listing page into an ordered slot array aligned to the
  // in-game 5×5 grid. Each .stamp-album-grid cell is a <div> holding either a
  // real stamp <img> (src=…/items/FILE.gif, alt=name) or a no_stamp.gif blank.
  // Returns [{ name, image } | null, …] or null if the grid couldn't be found.
  function jnParseAlbum(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const grids = doc.querySelectorAll('.stamp-album-grid');
    if (!grids.length) return null;

    const slots = [];
    grids.forEach(function (grid) {
      grid.querySelectorAll(':scope > div').forEach(function (cell) {
        const img = cell.querySelector('img');
        const src = img ? (img.getAttribute('src') || '') : '';
        const m = src.match(/\/items\/([^/?#]+)$/);
        if (!img || src.indexOf('no_stamp') !== -1 || !m) { slots.push(null); return; }
        const name = (img.getAttribute('alt') || img.getAttribute('title') || '').trim();
        // Store bare filename to match the bundled STAMP_MAP format (see S()).
        slots.push({ name: name, image: m[1] });
      });
    });
    return slots;
  }

  // Merge a parsed slot array into STAMP_MAP[pid], filling null slots only.
  // Mutates STAMP_MAP in place; returns the number of slots newly filled.
  function jnMergeIntoMap(pid, slots) {
    const map = STAMP_MAP[pid];
    if (!map || !slots) return 0;
    let filled = 0;
    for (let i = 0; i < map.length && i < slots.length; i++) {
      if (map[i] == null && slots[i]) { map[i] = slots[i]; filled++; }
    }
    return filled;
  }

  // Patch STAMP_MAP with any cached JellyNeo data for a page before first render.
  function jnApplyCache(pid) {
    const entry = jnLoadCache()[pid];
    if (entry && entry.slots) jnMergeIntoMap(pid, entry.slots);
  }

  // Button handler: fetch → parse → merge → cache → re-render in place.
  async function onCheckJellyNeo(btn) {
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Checking JellyNeo…';
    try {
      const slots = jnParseAlbum(await jnFetch(jnAlbumUrl(pageId)));
      if (!slots) throw new Error('could not parse JellyNeo page');

      const filled = jnMergeIntoMap(pageId, slots);

      // Cache the full parsed array so future loads fill without re-fetching.
      const cache = jnLoadCache();
      cache[pageId] = { fetchedAt: Date.now(), slots: slots };
      jnSaveCache(cache);

      if (filled > 0) {
        renderAlbumBody(); // re-apply ghosts + rebuild the collection panel
        btn.textContent = '+' + filled + ' new';
        if (NPH.ui && NPH.ui.showToast) {
          NPH.ui.showToast('Added ' + filled + ' newly-released stamp'
            + (filled === 1 ? '' : 's') + ' from JellyNeo', { type: 'success' });
        }
      } else {
        btn.textContent = 'Up to date';
        if (NPH.ui && NPH.ui.showToast) {
          NPH.ui.showToast('This album page is already up to date', { type: 'info' });
        }
      }
    } catch (e) {
      console.warn('[NPH Stamps] JellyNeo check failed', e);
      btn.textContent = 'Failed';
      if (NPH.ui && NPH.ui.showToast) {
        NPH.ui.showToast('Could not reach JellyNeo: ' + e.message, { type: 'error' });
      }
    } finally {
      setTimeout(function () { btn.disabled = false; btn.textContent = original; }, 2500);
    }
  }

  // ─── Navigation Enhancement ─────────────────────────────────────────────────

  function buildAlbumUrl(pid) {
    return '/stamps.phtml?type=album&page_id=' + pid + '&owner=' + encodeURIComponent(owner);
  }

  function renderNavigation() {
    // Neopets removed the inner `<div style="...635px...">` wrapper, so the
    // nav <p> and top <center> block now sit directly under <td class="content">.
    const contentDiv = document.querySelector('td.content');
    if (!contentDiv) return;

    const paragraphs = contentDiv.querySelectorAll('p');
    let navParagraph = null;

    for (const p of paragraphs) {
      if (p.querySelectorAll('a[href*="page_id="]').length > 10) {
        navParagraph = p;
        break;
      }
    }

    if (!navParagraph) return;

    const progress = loadProgress();
    const isOwn = !owner;

    // ── Build new navigation ──
    const nav = document.createElement('div');
    nav.id = 'nph-stamp-nav';
    nav.className = 'nph-ui-stack-sm';

    // Top utility links
    const topLinks = document.createElement('div');
    topLinks.className = 'nph-ui-row';
    topLinks.style.cssText = 'justify-content:center; flex-wrap:wrap; gap:16px;';
    const utilLinks = [
      { label: 'Main Page', href: '/stamps.phtml' },
      { label: 'My Album', href: '/stamps.phtml?type=album&page_id=1' },
      { label: 'Overview', href: '/stamps.phtml?type=progress' },
      { label: 'Post Office Kiosk', href: '/objects.phtml?type=shop&obj_type=58' },
      { label: 'Hi-Scores', href: '/gamescores.phtml?game_id=346' },
    ];
    for (const link of utilLinks) {
      const a = document.createElement('a');
      a.href = link.href;
      a.className = 'nph-ui-link nph-ui-text-bold';
      a.textContent = link.label;
      topLinks.appendChild(a);
    }

    nav.appendChild(topLinks);

    const divider = document.createElement('hr');
    divider.className = 'nph-ui-divider';
    nav.appendChild(divider);

    // Search + sort row
    const searchRow = document.createElement('div');
    searchRow.className = 'nph-ui-row';

    const search = document.createElement('input');
    search.type = 'text';
    search.id = 'nph-stamp-search';
    search.className = 'nph-ui-input nph-ui-input-sm';
    search.style.flex = '1';
    search.placeholder = 'Search pages\u2026';
    searchRow.appendChild(search);

    // Sort controls
    const sortBar = document.createElement('div');
    sortBar.id = 'nph-stamp-sort';
    sortBar.className = 'nph-ui-btn-group';
    const sorts = [
      { key: 'default', label: 'Default' },
      { key: 'alpha', label: 'A\u2013Z' },
      { key: 'completion', label: 'Completion' },
    ];
    let currentSort = 'default';

    for (const s of sorts) {
      const btn = document.createElement('button');
      btn.textContent = s.label;
      btn.className = 'nph-ui-btn nph-ui-btn-sm';
      btn.dataset.sort = s.key;
      if (s.key === 'default') btn.classList.add('is-active');
      btn.addEventListener('click', function () {
        currentSort = s.key;
        sortBar.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('is-active', b.dataset.sort === currentSort);
        });
        applySort();
      });
      sortBar.appendChild(btn);
    }
    searchRow.appendChild(sortBar);
    nav.appendChild(searchRow);

    // Scrollable list
    const list = document.createElement('div');
    list.id = 'nph-stamp-list';
    list.className = 'nph-ui-surface';

    const rowData = []; // { el, id, name, owned, total, pct }

    for (const page of PAGES) {
      const row = document.createElement('div');
      row.className = 'nph-ui-list-row';
      row.dataset.search = page.name.toLowerCase();

      // Page link
      const url = buildAlbumUrl(page.id);
      const link = document.createElement('a');
      link.className = 'nph-ui-link nph-ui-text-ellipsis';
      link.style.flex = '1';
      link.href = url;
      link.textContent = page.name;
      if (isAlbumPage && page.id === pageId) {
        link.classList.add('is-active', 'nph-ui-text-accent', 'nph-ui-text-bold');
      }
      row.appendChild(link);

      // Whole row is clickable
      row.addEventListener('click', function (e) {
        if (e.target.tagName !== 'A') window.location.href = url;
      });

      // Progress badge (own album only, from stored data)
      const prog = progress[page.id];
      let pct = -1;
      if (isOwn && prog && prog.total > 0) {
        pct = Math.round((prog.owned / prog.total) * 100);
        const badge = document.createElement('span');
        badge.className = 'nph-ui-badge nph-ui-text-mono'
          + (pct === 100 ? ' nph-ui-badge-success' : ' nph-ui-badge-muted');
        badge.textContent = prog.owned + '/' + prog.total;
        row.appendChild(badge);
      }

      list.appendChild(row);
      rowData.push({ el: row, id: page.id, name: page.name, owned: prog ? prog.owned : 0, total: prog ? prog.total : 0, pct: pct });
    }

    nav.appendChild(list);

    // Sort logic
    function applySort() {
      var sorted = rowData.slice();
      if (currentSort === 'alpha') {
        sorted.sort(function (a, b) { return a.name.localeCompare(b.name); });
      } else if (currentSort === 'completion') {
        sorted.sort(function (a, b) {
          // Pages with progress first, sorted by % descending
          if (a.pct === -1 && b.pct === -1) return a.id - b.id;
          if (a.pct === -1) return 1;
          if (b.pct === -1) return -1;
          return b.pct - a.pct || a.id - b.id;
        });
      }
      // else default: page order (already in rowData order)

      for (var i = 0; i < sorted.length; i++) {
        list.appendChild(sorted[i].el);
      }
    }

    // Search filtering
    search.addEventListener('input', function () {
      const q = search.value.toLowerCase().trim();
      for (const rd of rowData) {
        const match = !q || rd.el.dataset.search.includes(q);
        rd.el.hidden = !match;
      }
    });

    // Scroll active item into view after render
    requestAnimationFrame(function () {
      const active = list.querySelector('.is-active');
      if (active) {
        const row = active.closest('.nph-ui-list-row');
        if (row) row.scrollIntoView({ block: 'center' });
      }
    });

    // Replace old navigation
    navParagraph.replaceWith(nav);

    // Hide the original top nav center block
    const centerNav = contentDiv.querySelector('center');
    if (centerNav) centerNav.style.display = 'none';
  }

  // ─── Stamp Grid Helpers ──────────────────────────────────────────────────────

  function findStampTable() {
    const tables = document.querySelectorAll('table[align="center"][width="450"]');
    for (const table of tables) {
      const tds = table.querySelectorAll('td[width="90"]');
      if (tds.length > 0) return table;
    }
    return null;
  }

  function getStampCells(table) {
    const cells = [];
    const rows = table.querySelectorAll('tr');
    for (const row of rows) {
      const tds = row.querySelectorAll('td[width="90"]');
      for (const td of tds) cells.push(td);
    }
    return cells;
  }

  // ─── Collection Tracking ────────────────────────────────────────────────────
  // Scrape owned stamps BEFORE ghost placeholders are applied.
  // Returns { owned: [...names], missing: [...names], ownedCount, totalSlots }

  function scrapeCollection(cells, mapping) {
    const owned = [];
    const missing = [];

    for (let i = 0; i < cells.length && i < mapping.length; i++) {
      const stamp = mapping[i];
      if (!stamp) continue; // unreleased slot, skip

      const img = cells[i].querySelector('img');
      if (!img) continue;

      const isNoStamp = img.src.includes('no_stamp') || img.alt === 'No Stamp';
      if (isNoStamp) {
        missing.push(stamp.name);
      } else {
        owned.push(stamp.name);
      }
    }

    return { owned, missing, ownedCount: owned.length, totalSlots: owned.length + missing.length };
  }

  // ─── Ghost Stamp Placeholders ───────────────────────────────────────────────

  function applyGhostStamps(cells, mapping) {
    for (let i = 0; i < cells.length && i < mapping.length; i++) {
      const stamp = mapping[i];
      if (!stamp) continue;

      const img = cells[i].querySelector('img');
      if (!img) continue;

      const isNoStamp = img.src.includes('no_stamp') || img.alt === 'No Stamp';
      if (!isNoStamp) continue;

      img.src = 'https://images.neopets.com/items/' + stamp.image;
      img.alt = stamp.name;
      img.title = stamp.name + ' (not collected)';
      img.classList.add('nph-stamp-ghost');
    }
  }

  // ─── Collection Summary Panel ───────────────────────────────────────────────

  const formatNP = NPH.formatNP;

  function shortNP(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(n);
  }

  async function renderCollectionPanel(stampTable, collection) {
    const { owned, missing, ownedCount, totalSlots } = collection;
    if (totalSlots === 0) return;

    const pct = Math.round((ownedCount / totalSlots) * 100);

    // Look up prices for owned and missing stamps
    let ownedValue = 0, ownedPriced = 0;
    let fullValue = 0, fullPriced = 0;

    for (const name of owned) {
      const entry = await NPH.items?.getItem(name);
      if (entry && entry.price) {
        ownedValue += entry.price;
        ownedPriced++;
        fullValue += entry.price;
        fullPriced++;
      }
    }

    let missingValue = 0, missingPriced = 0;
    for (const name of missing) {
      const entry = await NPH.items?.getItem(name);
      if (entry && entry.price) {
        missingValue += entry.price;
        missingPriced++;
        fullValue += entry.price;
        fullPriced++;
      }
    }

    // Build panel
    const panel = document.createElement('div');
    panel.id = 'nph-stamp-collection';
    panel.className = 'nph-ui-stack-sm';

    // Progress bar
    const bar = document.createElement('div');
    bar.className = 'nph-ui-progress';
    bar.innerHTML = '<div class="nph-ui-progress-bar" style="width:' + pct + '%;"></div>';
    panel.appendChild(bar);

    // Stats line
    const stats = document.createElement('div');
    stats.className = 'nph-ui-text-sm';
    stats.style.textAlign = 'center';

    let html = '<b>' + ownedCount + '</b>/' + totalSlots + ' collected (' + pct + '%)';

    if (fullPriced > 0) {
      html += ' &mdash; <span class="nph-ui-text-success nph-ui-text-bold" title="' + formatNP(ownedValue) + '">' + shortNP(ownedValue) + '</span>';
      html += '/<span class="nph-ui-text-muted" title="' + formatNP(fullValue) + '">' + shortNP(fullValue) + '</span>';
      if (missingPriced > 0) {
        html += ' <span class="nph-ui-text-error nph-ui-text-bold" title="' + formatNP(missingValue) + '">(-' + shortNP(missingValue) + ')</span>';
      }
    }

    stats.innerHTML = html;
    panel.appendChild(stats);

    // Insert after the title row (first <tr> with colspan) inside the stamp table
    const titleRow = stampTable.querySelector('tr td[colspan]');
    if (titleRow) {
      const tr = titleRow.closest('tr');
      const wrapperRow = document.createElement('tr');
      const wrapperCell = document.createElement('td');
      wrapperCell.colSpan = 5;
      wrapperCell.appendChild(panel);
      wrapperRow.appendChild(wrapperCell);
      tr.parentNode.insertBefore(wrapperRow, tr.nextSibling);
    } else {
      stampTable.parentNode.insertBefore(panel, stampTable);
    }
  }

  // ─── Main ───────────────────────────────────────────────────────────────────

  // Scrape → ghost → panel for the current album page. Idempotent: removes any
  // prior collection panel first, so the JellyNeo button can call it again after
  // a merge to refresh ghosts and the collected/total counts in place.
  function renderAlbumBody() {
    const mapping = STAMP_MAP[pageId];
    if (!mapping) return;

    const stampTable = findStampTable();
    if (!stampTable) return;

    const cells = getStampCells(stampTable);

    // 1. Scrape collection BEFORE ghost replacement
    const collection = scrapeCollection(cells, mapping);

    // 2. Persist progress for own album
    if (!owner) savePageProgress(pageId, collection.ownedCount, collection.totalSlots);

    // 3. Apply ghost placeholders
    applyGhostStamps(cells, mapping);

    // A page is "still in progress" only if a cell remains unaccounted for after
    // ghosting — i.e. it still shows no_stamp because our map has a null there.
    // That's exactly what JellyNeo could fill, so it gates the button.
    const hasGaps = cells.some(function (c) {
      const img = c.querySelector('img');
      return img && (img.src.includes('no_stamp') || img.alt === 'No Stamp');
    });

    // 4. Render collection panel with price data (drop a prior one first)
    const prevPanel = document.getElementById('nph-stamp-collection');
    if (prevPanel) {
      const row = prevPanel.closest('tr');
      if (row) row.remove(); else prevPanel.remove();
    }
    renderCollectionPanel(stampTable, collection); // async price lookups; fire-and-forget

    // 5. JellyNeo button, placed below the stamp grid + count
    placeJellyNeoButton(stampTable, hasGaps);
  }

  // Drop the "Check JellyNeo" button below the stamp table (under the grid and
  // the collection count). Only for in-progress pages: if every empty slot
  // already has a placeholder (no gaps), there's nothing to fill, so we skip it
  // — and remove a prior button if a fetch just completed the page. The button
  // is only useful with the companion updater installed, so without it we render
  // nothing at all (no empty row). If the updater announces itself after the
  // album has rendered, jnOnUpdaterReady replays this with the saved context.
  function placeJellyNeoButton(stampTable, hasGaps) {
    // Remember the request so a late updater handshake can place the button.
    jnPlaceCtx = { stampTable: stampTable, hasGaps: hasGaps };

    const existing = document.getElementById('nph-stamp-jn-btnrow');
    if (!STAMP_MAP[pageId] || !hasGaps) { if (existing) existing.remove(); return; }
    if (!jnUpdaterReady) return; // no updater → no button, no empty row
    if (existing) return; // already placed; must survive its own click

    const row = document.createElement('div');
    row.id = 'nph-stamp-jn-btnrow';
    row.className = 'nph-ui-row';
    row.style.cssText = 'justify-content:center; margin:10px auto; max-width:450px;';

    const jnBtn = document.createElement('button');
    jnBtn.className = 'nph-ui-btn nph-ui-btn-sm';
    jnBtn.textContent = 'Check JellyNeo for Updates';
    jnBtn.title = 'Fetch this page from JellyNeo and fill in any newly-released stamps';
    jnBtn.addEventListener('click', function () { onCheckJellyNeo(jnBtn); });
    row.appendChild(jnBtn);

    stampTable.parentNode.insertBefore(row, stampTable.nextSibling);
  }

  function main() {
    // Patch STAMP_MAP with any previously-fetched JellyNeo data before render
    // so cached new stamps show as ghosts without re-clicking the button.
    if (isAlbumPage) jnApplyCache(pageId);

    // Begin probing for the JellyNeo updater; reveals the button if/when present.
    jnStartHandshake();

    renderNavigation();

    if (!isAlbumPage) return;

    renderAlbumBody();
  }
})();
