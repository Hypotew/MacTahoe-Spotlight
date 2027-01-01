// MacTahoe Spotlight: unit conversions
// SPDX-License-Identifier: GPL-3.0-or-later

import {C_} from './i18n.js';

// Each dimension lists its units as [symbol, factor to the base unit, symbol
// shown when no target is typed, other names]. Names are written without
// accents nor plural "s", see fold() and findUnit(). Symbols that differ in other
// languages are marked at the end of this list.
const DIMENSIONS = [
    [ // Length, in metres
        ['nm', 1e-9, 'µm', 'nanometre nanometer'],
        ['µm', 1e-6, 'mm', 'um micrometre micrometer micron'],
        ['mm', 1e-3, 'in', 'millimetre millimeter'],
        ['cm', 1e-2, 'in', 'centimetre centimeter'],
        ['dm', 0.1, 'cm', 'decimetre decimeter'],
        ['m', 1, 'ft', 'metre meter'],
        ['km', 1e3, 'mi', 'kilometre kilometer'],
        ['in', 0.0254, 'cm', 'pouce po inch inches "'],
        ['ft', 0.3048, 'm', 'pied foot feet \''],
        ['yd', 0.9144, 'm', 'yard'],
        ['mi', 1609.344, 'km', 'mile mille'],
        ['nmi', 1852, 'km', 'mille_marin mille_nautique nautical_mile'],
        ['ly', 9460730472580800, 'km', 'light-year light_year annee-lumiere annee_lumiere al'],
    ], [ // Mass, in kilograms
        ['mg', 1e-6, 'g', 'milligramme milligram'],
        ['g', 1e-3, 'oz', 'gramme gram'],
        ['kg', 1, 'lb', 'kilogramme kilogram kilo'],
        ['t', 1e3, 'kg', 'tonne'],
        ['oz', 0.028349523125, 'g', 'once ounce'],
        ['lb', 0.45359237, 'kg', 'livre pound lbs'],
        ['st', 6.35029318, 'kg', 'stone'],
    ], [ // Volume, in litres
        ['ml', 1e-3, 'fl oz', 'millilitre milliliter'],
        ['cl', 1e-2, 'fl oz', 'centilitre centiliter'],
        ['dl', 0.1, 'l', 'decilitre deciliter'],
        ['l', 1, 'US gal', 'litre liter'],
        ['cm³', 1e-3, 'ml', 'centimetre_cube cubic_centimeter cc'],
        ['m³', 1e3, 'l', 'metre_cube cubic_meter'],
        ['tbsp', 0.015, 'ml', 'tablespoon cuillere_a_soupe'],
        ['tsp', 0.005, 'ml', 'teaspoon cuillere_a_cafe'],
        ['fl oz', 0.0295735295625, 'ml', 'floz once_liquide fluid_ounce'],
        ['US cup', 0.2365882365, 'ml', 'cup tasse tasse_US'],
        ['US pint', 0.473176473, 'l', 'pint pinte pinte_US'],
        ['US gal', 3.785411784, 'l', 'gallon gal gal_US'],
    ], [ // Area, in square metres
        ['cm²', 1e-4, 'in²', 'centimetre_carre square_centimeter'],
        ['m²', 1, 'ft²', 'metre_carre square_meter'],
        ['km²', 1e6, 'mi²', 'kilometre_carre square_kilometer'],
        ['ha', 1e4, 'm²', 'hectare'],
        ['acre', 4046.8564224, 'ha', ''],
        ['in²', 0.00064516, 'cm²', 'pouce_carre square_inch'],
        ['ft²', 0.09290304, 'm²', 'pied_carre square_foot square_feet sqft'],
        ['mi²', 2589988.110336, 'km²', 'mile_carre square_mile'],
    ], [ // Speed, in metres per second
        ['km/h', 1 / 3.6, 'mph', 'kmh kph kilometre_par_heure kilometre/heure'],
        ['m/s', 1, 'km/h', 'metre_par_seconde metre/seconde'],
        ['mph', 0.44704, 'km/h', 'mi/h mile_par_heure'],
        ['knots', 1852 / 3600, 'km/h', 'knot noeud kt kn'],
    ], [ // Time, in seconds
        ['ms', 1e-3, 's', 'milliseconde millisecond'],
        ['s', 1, 'min', 'sec seconde second'],
        ['min', 60, 's', 'mn minute'],
        ['h', 3600, 'min', 'heure hour'],
        ['days', 86400, 'h', 'day d jour j'],
        ['weeks', 604800, 'days', 'week semaine sem sem.'],
        ['months', 2629800, 'days', 'month mois'],
        ['years', 31557600, 'days', 'year an annee'],
    ], [ // Data, in bytes
        ['bit', 1 / 8, 'B', ''],
        ['kbit', 125, 'kB', 'Kb'],
        ['Mbit', 125e3, 'MB', 'Mb'],
        ['Gbit', 125e6, 'GB', 'Gb'],
        ['B', 1, 'bit', 'byte octet o'],
        ['kB', 1e3, 'KiB', 'ko kb kilobyte kilooctet'],
        ['MB', 1e6, 'MiB', 'Mo mb megabyte megaoctet'],
        ['GB', 1e9, 'GiB', 'Go gb gigabyte gigaoctet'],
        ['TB', 1e12, 'TiB', 'To tb terabyte teraoctet'],
        ['KiB', 1024, 'kB', 'Kio'],
        ['MiB', 1024 ** 2, 'MB', 'Mio'],
        ['GiB', 1024 ** 3, 'GB', 'Gio'],
        ['TiB', 1024 ** 4, 'TB', 'Tio'],
    ], [ // Energy, in joules
        ['J', 1, 'cal', 'joule'],
        ['kJ', 1e3, 'kcal', 'kilojoule'],
        ['cal', 4.184, 'J', 'calorie'],
        ['kcal', 4184, 'kJ', 'kilocalorie'],
        ['Wh', 3600, 'kJ', 'wattheure watt-heure'],
        ['kWh', 3.6e6, 'kJ', 'kilowattheure kilowatt-heure'],
    ], [ // Power, in watts
        ['W', 1, 'ch', 'watt'],
        ['kW', 1e3, 'ch', 'kilowatt'],
        ['MW', 1e6, 'kW', 'megawatt'],
        ['ch', 735.49875, 'kW', 'cheval chevaux cv'],
        ['hp', 745.69987158227, 'kW', 'horsepower'],
    ], [ // Pressure, in pascals
        ['Pa', 1, 'hPa', 'pascal'],
        ['hPa', 100, 'bar', 'hectopascal mbar millibar'],
        ['kPa', 1e3, 'bar', 'kilopascal'],
        ['bar', 1e5, 'psi', ''],
        ['psi', 6894.757293168, 'bar', ''],
        ['atm', 101325, 'bar', 'atmosphere'],
    ], [ // Temperature, in kelvins: these also have an offset
        ['°C', 1, '°F', 'c ° degre degre_celsius celsius', 273.15],
        ['°F', 5 / 9, '°C', 'f fahrenheit degre_fahrenheit', 459.67 * 5 / 9],
        ['K', 1, '°C', 'kelvin', 0],
    ],
];

// For xgettext only.
const _TRANSLATED = () => [
    C_('unit', 'ly'), C_('unit', 'tbsp'), C_('unit', 'tsp'), C_('unit', 'US cup'),
    C_('unit', 'US pint'), C_('unit', 'US gal'), C_('unit', 'knots'), C_('unit', 'days'),
    C_('unit', 'weeks'), C_('unit', 'months'), C_('unit', 'years'), C_('unit', 'B'),
    C_('unit', 'kB'), C_('unit', 'MB'), C_('unit', 'GB'), C_('unit', 'TB'),
    C_('unit', 'KiB'), C_('unit', 'MiB'), C_('unit', 'GiB'), C_('unit', 'TiB'),
];

const SEPARATOR = /\s+(?:en|in|to|vers)(?:\s+|$)|\s*(?:->|→|=)\s*/g;
// The spaces of "10 000" are thousands separators.
const AMOUNT = /^([-+−]?\s*(?:\d{1,3}(?:\s\d{3})+|\d+)?(?:[.,]\d+)?)\s*(\D.*)$/;

// Without accents nor exponents: "mètres carrés" and "m²" become plain text.
function fold(text) {
    return text.replace(/º/g, '°').replace(/’/g, '\'').normalize('NFKD')
        .replace(/\p{M}/gu, '').replace(/œ/g, 'oe').replace(/\s+/g, ' ').trim();
}

const UNITS = DIMENSIONS.flatMap((units, dimension) =>
    units.map(([symbol, factor, target, names, offset = 0]) => ({
        symbol, factor, target, offset, dimension,
        names: [symbol, ...names.split(' ').filter(n => n)].map(n => fold(n.replace(/_/g, ' '))),
    })));

// Exact case first, as it tells Mb (bits) from MB (bytes).
function findUnit(text) {
    const lower = text.toLowerCase();
    const singular = lower.replace(/([a-z]{2})s(?= |$)/g, '$1');
    return UNITS.find(u => u.names.includes(text)) ??
        UNITS.find(u => u.names.some(n => n.toLowerCase() === lower)) ??
        UNITS.find(u => u.names.some(n => n.toLowerCase() === singular));
}

function findTarget(text, from) {
    const usual = UNITS.find(u => u.symbol === from.target);
    if (!text)
        return usual;
    const unit = findUnit(text);
    if (unit?.dimension === from.dimension)
        return unit;
    // Still being typed: "mil" for miles. Keeps the result from blinking.
    const start = text.toLowerCase();
    return [usual, ...UNITS].find(u => u.dimension === from.dimension &&
        u.names.some(n => n.toLowerCase().startsWith(start)));
}

// Four decimals, or four significant digits below 1.
function format(value) {
    const options = Math.abs(value) >= 1
        ? {maximumFractionDigits: 4} : {maximumSignificantDigits: 4};
    return (Number(value.toPrecision(12)) || 0)
        .toLocaleString(undefined, {...options, useGrouping: false});
}

function convertBetween(amount, from, to) {
    const base = amount * from.factor + from.offset;
    // Nothing is colder than absolute zero.
    if (from.offset + to.offset > 0 && base < -1e-9)
        return null;
    const value = (base - to.offset) / to.factor;
    return Number.isFinite(value) ? {value: format(value), unit: C_('unit', to.symbol)} : null;
}

// "10 km en miles" or just "10 km". Returns {value, unit}, or null when the
// text is not a conversion.
export function convert(text) {
    const match = AMOUNT.exec(text.trim());
    if (!match || !/\d/.test(match[1]))
        return null;
    const amount = parseFloat(match[1].replace(/\s/g, '').replace('−', '-').replace(',', '.'));
    const rest = match[2];

    // A separator being typed ("10 km e") counts as not there yet.
    const alone = findUnit(fold(rest)) ??
        findUnit(fold(rest.replace(/\s+(?:e|i|t|v|ve|ver|-)$/, '')));
    if (alone)
        return convertBetween(amount, alone, findTarget('', alone));

    // "in" is both a separator and a unit, so every split is tried.
    for (const separator of rest.matchAll(SEPARATOR)) {
        const from = findUnit(fold(rest.slice(0, separator.index)));
        const to = from && findTarget(
            fold(rest.slice(separator.index + separator[0].length)), from);
        if (to)
            return convertBetween(amount, from, to);
    }
    return null;
}
