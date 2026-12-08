var fs = require('fs');
var path = require('path');

var DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
var SLOTS_PER_DAY = 48;

function parseWeek(value) {
	var match = String(value == null ? '' : value).match(/^S?(\d{1,2})$/i);
	if (!match) {
		throw new Error('Semaine invalide : fournir un numéro compris entre 1 et 53.');
	}

	var week = Number(match[1]);
	if (week < 1 || week > 53) {
		throw new Error('Semaine invalide : fournir un numéro compris entre 1 et 53.');
	}
	return week;
}

function parsePla(data) {
	var lines = data.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
	while (lines.length && lines[lines.length - 1] === '') {
		lines.pop();
	}

	if (lines.length !== 50) {
		throw new Error('Structure .pla invalide : le fichier doit contenir un titre, les jours et 48 créneaux.');
	}

	var title = lines[0].match(/^###\s+(.+?)\s+--\s+(.+?)\s*$/);
	if (!title || !title[1].trim() || !title[2].trim()) {
		throw new Error('Titre .pla invalide ou informations de titulaire manquantes.');
	}

	var days = lines[1].split(';').map(function (day) { return day.trim().toLowerCase(); });
	if (days.length !== DAYS.length || days.some(function (day, index) { return day !== DAYS[index]; })) {
		throw new Error('Ligne des jours .pla invalide.');
	}

	var planImport = lines.slice(2).map(function (line, rowIndex) {
		var cells = line.replace(/;$/, '').split(';').map(function (cell) { return cell.trim(); });
		if (cells.length !== DAYS.length || cells.some(function (cell) { return cell.length === 0; })) {
			throw new Error('Créneau .pla invalide à la ligne ' + (rowIndex + 3) + ' : 7 cases non vides sont requises.');
		}
		return cells;
	});

	if (planImport.length !== SLOTS_PER_DAY) {
		throw new Error('Un planning .pla doit contenir exactement 48 créneaux.');
	}

	return {
		title: title[1].trim(),
		detail: title[2].trim(),
		planImport: planImport
	};
}

function filenameInfo(filePath) {
	var match = path.basename(filePath).match(/^S(\d{1,2})(?:_(\d{1,2}))?_(Int|Dom)_(.+)\.pla$/i);
	if (!match) {
		throw new Error('Nom de fichier .pla invalide : format attendu Semaine[_Fin]_(Int|Dom)_Titulaire.pla.');
	}

	var firstWeek = Number(match[1]);
	var lastWeek = Number(match[2] || match[1]);
	if (firstWeek < 1 || lastWeek > 53 || firstWeek > lastWeek) {
		throw new Error('Plage de semaines invalide dans le nom du fichier .pla.');
	}
	return {
		firstWeek: firstWeek,
		lastWeek: lastWeek,
		type: match[3].toLowerCase() === 'int' ? 'intervenant' : 'domicile'
	};
}

function normalizeHolder(value) {
	return value.trim().toLocaleLowerCase('fr').replace(/\s+/g, ' ');
}

function samePath(first, second) {
	return path.resolve(first).toLowerCase() === path.resolve(second).toLowerCase();
}

function importPla(filePath, options) {
	options = options || {};
	if (!filePath) {
		throw new Error('Chemin du fichier .pla manquant.');
	}
	if (!options.week) {
		throw new Error('Option --week manquante.');
	}
	if (path.extname(filePath).toLowerCase() !== '.pla') {
		throw new Error('Le fichier source doit être au format .pla.');
	}

	var week = parseWeek(options.week);
	var source = path.resolve(filePath);
	var parsed = parsePla(fs.readFileSync(source, 'utf8'));
	var info = filenameInfo(source);
	if (week < info.firstWeek || week > info.lastWeek) {
		throw new Error('La semaine demandée ne correspond pas à la plage du fichier .pla.');
	}

	var destinationRoot = path.resolve(options.destinationRoot || path.join(__dirname, 'data_SujetA'));
	var destinationDirectory = path.join(destinationRoot, info.type === 'intervenant' ? 'planningInterv' : 'planningDom');
	fs.mkdirSync(destinationDirectory, { recursive: true });

	var holder = normalizeHolder(parsed.title);
	var existingFiles = fs.readdirSync(destinationDirectory).filter(function (name) {
		return path.extname(name).toLowerCase() === '.pla';
	});
	existingFiles.forEach(function (name) {
		var existingPath = path.join(destinationDirectory, name);
		var existingInfo;
		try {
			existingInfo = filenameInfo(existingPath);
		} catch (error) {
			return;
		}
		if (existingInfo.type !== info.type || week < existingInfo.firstWeek || week > existingInfo.lastWeek) {
			return;
		}
		var existing;
		try {
			existing = parsePla(fs.readFileSync(existingPath, 'utf8'));
		} catch (error) {
			return;
		}
		if (normalizeHolder(existing.title) === holder) {
			throw new Error('Un planning existe déjà pour ce titulaire et cette semaine : ' + existingPath);
		}
	});

	var destination = path.join(destinationDirectory, path.basename(source));
	if (samePath(source, destination)) {
		throw new Error('Le planning existe déjà dans la base de données : ' + destination);
	}
	fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
	return {
		message: 'Import .pla réussi : ' + destination,
		path: destination,
		planImport: parsed.planImport
	};
}

function unfoldIcal(data) {
	var physicalLines = data.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
	var lines = [];
	physicalLines.forEach(function (line) {
		if (/^[ \t]/.test(line) && lines.length) {
			lines[lines.length - 1] += line.slice(1);
		} else if (line.length) {
			lines.push(line);
		}
	});
	return lines;
}

function parseIcal(data) {
	var lines = unfoldIcal(data);
	var stack = [];
	var beginCount = 0;
	var endCount = 0;
	var calendarCount = 0;
	var events = [];
	var currentEvent = null;

	lines.forEach(function (line) {
		var component = line.match(/^(BEGIN|END):([A-Z0-9-]+)$/i);
		if (component) {
			var action = component[1].toUpperCase();
			var name = component[2].toUpperCase();
			if (action === 'BEGIN') {
				beginCount++;
				if (name === 'VCALENDAR') {
					calendarCount++;
				}
				if (name === 'VEVENT') {
					currentEvent = { properties: Object.create(null) };
				}
				stack.push(name);
			} else {
				endCount++;
				if (!stack.length || stack.pop() !== name) {
					throw new Error('Fichier iCalendar invalide : composants BEGIN/END non équilibrés.');
				}
				if (name === 'VEVENT' && currentEvent) {
					events.push(currentEvent);
					currentEvent = null;
				}
			}
			return;
		}

		if (!currentEvent || stack[stack.length - 1] !== 'VEVENT') {
			return;
		}
		var colon = line.indexOf(':');
		if (colon < 1) {
			return;
		}
		var left = line.slice(0, colon).split(';');
		var property = {
			value: line.slice(colon + 1)
		};
		var key = left[0].toUpperCase();
		if (!currentEvent.properties[key]) {
			currentEvent.properties[key] = [];
		}
		currentEvent.properties[key].push(property);
	});

	if (beginCount !== endCount || stack.length !== 0 || calendarCount !== 1) {
		throw new Error('Fichier iCalendar invalide : VCALENDAR absent ou composants BEGIN/END déséquilibrés.');
	}
	return events;
}

function unescapeIcalText(value) {
	return value.replace(/\\[nN]/g, '\n').replace(/\\([\\,;])/g, '$1');
}

function parseIcalDate(property) {
	if (!property) {
		return null;
	}
	var value = property.value;
	var match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i);
	if (!match) {
		throw new Error('Date iCalendar invalide : ' + value);
	}
	var year = Number(match[1]);
	var month = Number(match[2]);
	var day = Number(match[3]);
	var hour = Number(match[4] || 0);
	var minute = Number(match[5] || 0);
	var second = Number(match[6] || 0);
	var check = new Date(Date.UTC(year, month - 1, day));
	if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day ||
		hour > 23 || minute > 59 || second > 60) {
		throw new Error('Date iCalendar invalide : ' + value);
	}
	return {
		dayNumber: Math.floor(Date.UTC(year, month - 1, day) / 86400000),
		minutes: hour * 60 + minute + second / 60,
		dateOnly: !match[4]
	};
}

function isoWeekInfo(dayNumber) {
	var date = new Date(dayNumber * 86400000);
	var weekday = (date.getUTCDay() + 6) % 7;
	date.setUTCDate(date.getUTCDate() - weekday + 3);
	var year = date.getUTCFullYear();
	var firstThursday = new Date(Date.UTC(year, 0, 4));
	var firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
	firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
	return {
		year: year,
		week: 1 + Math.round((date - firstThursday) / (7 * 86400000))
	};
}

function isoWeekStart(year, week) {
	var jan4 = new Date(Date.UTC(year, 0, 4));
	var weekday = (jan4.getUTCDay() + 6) % 7;
	var start = Math.floor(jan4.getTime() / 86400000) - weekday + (week - 1) * 7;
	if (isoWeekInfo(start).year !== year || isoWeekInfo(start).week !== week) {
		throw new Error('La semaine ' + week + ' n’existe pas pour l’année ' + year + '.');
	}
	return start;
}

function weekdayCode(dayNumber) {
	var weekday = new Date(dayNumber * 86400000).getUTCDay();
	return ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'][weekday === 0 ? 6 : weekday - 1];
}

function weekdayIndex(code) {
	return ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].indexOf(code);
}

function weekStart(dayNumber, weekStartCode) {
	var startCode = weekStartCode || 'MO';
	return dayNumber - ((weekdayIndex(weekdayCode(dayNumber)) - weekdayIndex(startCode) + 7) % 7);
}

function parseRule(property) {
	if (!property) {
		return null;
	}
	var rule = Object.create(null);
	property.value.split(';').forEach(function (part) {
		var index = part.indexOf('=');
		if (index < 1) {
			throw new Error('RRULE invalide : ' + property.value);
		}
		rule[part.slice(0, index).toUpperCase()] = part.slice(index + 1).toUpperCase();
	});
	var supported = ['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST'];
	Object.keys(rule).forEach(function (key) {
		if (supported.indexOf(key) < 0) {
			throw new Error('Règle de récurrence iCalendar non prise en charge : ' + key);
		}
	});
	if (['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].indexOf(rule.FREQ) < 0) {
		throw new Error('Fréquence RRULE non prise en charge : ' + rule.FREQ);
	}
	rule.INTERVAL = Number(rule.INTERVAL || 1);
	rule.COUNT = rule.COUNT ? Number(rule.COUNT) : null;
	if (!Number.isInteger(rule.INTERVAL) || rule.INTERVAL < 1 ||
		(rule.COUNT !== null && (!Number.isInteger(rule.COUNT) || rule.COUNT < 1))) {
		throw new Error('RRULE invalide : INTERVAL ou COUNT incorrect.');
	}
	rule.BYDAY = rule.BYDAY ? rule.BYDAY.split(',') : null;
	rule.BYMONTHDAY = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : null;
	rule.BYMONTH = rule.BYMONTH ? rule.BYMONTH.split(',').map(Number) : null;
	rule.UNTIL = rule.UNTIL ? parseIcalDate({ value: rule.UNTIL }) : null;
	if ((rule.WKST && weekdayIndex(rule.WKST) < 0) ||
		(rule.BYDAY && rule.BYDAY.some(function (day) { return !/^[+-]?\d{0,2}(MO|TU|WE|TH|FR|SA|SU)$/.test(day); })) ||
		(rule.BYMONTHDAY && rule.BYMONTHDAY.some(function (day) { return !Number.isInteger(day) || day === 0 || day < -31 || day > 31; })) ||
		(rule.BYMONTH && rule.BYMONTH.some(function (month) { return !Number.isInteger(month) || month < 1 || month > 12; }))) {
		throw new Error('Règle de récurrence iCalendar invalide.');
	}
	return rule;
}

function ordinalWeekdayMatches(dayNumber, token) {
	var match = token.match(/^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/);
	if (!match || weekdayCode(dayNumber) !== match[2]) {
		return false;
	}
	if (!match[1]) {
		return true;
	}
	var date = new Date(dayNumber * 86400000);
	var monthDay = date.getUTCDate();
	var ordinal = Math.floor((monthDay - 1) / 7) + 1;
	if (Number(match[1]) < 0) {
		var lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
		ordinal = -Math.floor((lastDay - monthDay) / 7) - 1;
	}
	return ordinal === Number(match[1]);
}

function recurrenceMatches(startDay, dayNumber, rule, startMinutes) {
	if (dayNumber < startDay) {
		return false;
	}
	var until = rule.UNTIL && rule.UNTIL.dayNumber * 1440 + (rule.UNTIL.dateOnly ? 1439 : rule.UNTIL.minutes);
	if (rule.UNTIL && dayNumber * 1440 + (startMinutes || 0) > until) {
		return false;
	}
	if (dayNumber === startDay) {
		return true;
	}
	var startDate = new Date(startDay * 86400000);
	var date = new Date(dayNumber * 86400000);
	var dayDifference = dayNumber - startDay;
	var monthDifference = (date.getUTCFullYear() - startDate.getUTCFullYear()) * 12 +
		date.getUTCMonth() - startDate.getUTCMonth();
	var selectedWeekdays = rule.BYDAY && rule.BYDAY.length ? rule.BYDAY :
		(rule.FREQ === 'WEEKLY' ? [weekdayCode(startDay)] : null);

	if (rule.FREQ === 'DAILY' && dayDifference % rule.INTERVAL !== 0) {
		return false;
	}
	if (rule.FREQ === 'WEEKLY') {
		var startWeek = weekStart(startDay, rule.WKST);
		var candidateWeek = weekStart(dayNumber, rule.WKST);
		if (Math.floor((candidateWeek - startWeek) / 7) % rule.INTERVAL !== 0) {
			return false;
		}
	}
	if (rule.FREQ === 'MONTHLY' && monthDifference % rule.INTERVAL !== 0) {
		return false;
	}
	if (rule.FREQ === 'YEARLY' && (date.getUTCFullYear() - startDate.getUTCFullYear()) % rule.INTERVAL !== 0) {
		return false;
	}

	if (rule.FREQ === 'MONTHLY' && rule.BYDAY && rule.BYDAY.some(function (token) { return /^[+-]?\d/.test(token); })) {
		if (!rule.BYDAY.some(function (token) { return ordinalWeekdayMatches(dayNumber, token); })) {
			return false;
		}
	} else if (selectedWeekdays &&
		!selectedWeekdays.some(function (token) { return ordinalWeekdayMatches(dayNumber, token); })) {
		return false;
	}

	var defaultMonthDay = startDate.getUTCDate();
	var lastDayOfMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
	if (rule.BYMONTHDAY && !rule.BYMONTHDAY.some(function (monthDay) {
		return date.getUTCDate() === (monthDay < 0 ? lastDayOfMonth + monthDay + 1 : monthDay);
	})) {
		return false;
	}
	if ((rule.FREQ === 'MONTHLY' || rule.FREQ === 'YEARLY') && !rule.BYMONTHDAY && !rule.BYDAY &&
		date.getUTCDate() !== defaultMonthDay) {
		return false;
	}
	if (rule.BYMONTH && rule.FREQ !== 'YEARLY' && rule.BYMONTH.indexOf(date.getUTCMonth() + 1) < 0) {
		return false;
	}
	if (rule.FREQ === 'YEARLY') {
		var months = rule.BYMONTH || [startDate.getUTCMonth() + 1];
		if (months.indexOf(date.getUTCMonth() + 1) < 0) {
			return false;
		}
	}
	return true;
}

function recurrenceCountThrough(startDay, dayNumber, rule, startMinutes) {
	var count = 0;
	if (dayNumber - startDay > 100000) {
		throw new Error('La récurrence iCalendar est trop ancienne pour être développée.');
	}
	for (var day = startDay; day <= dayNumber; day++) {
		if (recurrenceMatches(startDay, day, rule, startMinutes)) {
			count++;
		}
	}
	return count;
}

function eventText(event) {
	var properties = event.properties;
	var summary = properties.SUMMARY ? unescapeIcalText(properties.SUMMARY[0].value).trim() : '';
	var location = properties.LOCATION ? unescapeIcalText(properties.LOCATION[0].value).trim() : '';
	if (summary && location) {
		return (summary + ' (' + location + ')').replace(/[;\r\n]+/g, ' ').trim();
	}
	return (summary || location).replace(/[;\r\n]+/g, ' ').trim();
}

function importIcal(filePath, options) {
	options = options || {};
	if (!filePath) {
		throw new Error('Chemin du fichier .ics manquant.');
	}
	if (path.extname(filePath).toLowerCase() !== '.ics') {
		throw new Error('Le fichier source doit être au format .ics.');
	}
	var type = String(options.type || '').toLowerCase();
	if (type !== 'intervenant' && type !== 'domicile') {
		throw new Error('Option --type invalide : utiliser intervenant ou domicile.');
	}
	if (!options.name || !String(options.name).trim()) {
		throw new Error('Option --nom manquante.');
	}
	if (!options.week) {
		throw new Error('Option --week manquante.');
	}
	if (!options.out) {
		throw new Error('Option --out manquante.');
	}

	var week = parseWeek(options.week);
	var source = path.resolve(filePath);
	var events = parseIcal(fs.readFileSync(source, 'utf8'));
	var usable = events.map(function (event) {
		var properties = event.properties;
		var start = properties.DTSTART && parseIcalDate(properties.DTSTART[0]);
		var end = properties.DTEND && parseIcalDate(properties.DTEND[0]);
		var text = eventText(event);
		var location = properties.LOCATION ? unescapeIcalText(properties.LOCATION[0].value).trim() : '';
		if (!start || !end || !text) {
			return null;
		}
		var startAbsolute = start.dayNumber * 1440 + start.minutes;
		var endAbsolute = end.dayNumber * 1440 + end.minutes;
		if (endAbsolute <= startAbsolute) {
			throw new Error('Un événement iCalendar a une fin antérieure ou égale à son début.');
		}
		return {
			start: start,
			duration: endAbsolute - startAbsolute,
			text: text,
			location: location,
			rule: parseRule(properties.RRULE && properties.RRULE[0])
		};
	}).filter(Boolean);

	if (!usable.length) {
		throw new Error('Aucun événement exploitable dans le fichier iCalendar.');
	}

	var earliestStart = Math.min.apply(null, usable.map(function (event) { return event.start.dayNumber; }));
	var isoYear = isoWeekInfo(earliestStart).year;
	var weekStart = isoWeekStart(isoYear, week);
	var weekEnd = weekStart + 7;
	var planImport = Array.from({ length: SLOTS_PER_DAY }, function () { return Array(7).fill('vide'); });
	var occupied = Array.from({ length: SLOTS_PER_DAY }, function () { return Array(7).fill(false); });
	var importedCount = 0;

	usable.forEach(function (event) {
		var firstCandidate = Math.max(event.start.dayNumber, weekStart - Math.ceil(event.duration / 1440) - 1);
		for (var candidate = firstCandidate; candidate < weekEnd; candidate++) {
			var occurrence = candidate === event.start.dayNumber;
			if (event.rule) {
				occurrence = recurrenceMatches(event.start.dayNumber, candidate, event.rule, event.start.minutes);
				if (occurrence && event.rule.COUNT !== null &&
					recurrenceCountThrough(event.start.dayNumber, candidate, event.rule, event.start.minutes) > event.rule.COUNT) {
					occurrence = false;
				}
			}
			if (!occurrence) {
				continue;
			}

			var occurrenceStart = candidate * 1440 + event.start.minutes;
			var occurrenceEnd = occurrenceStart + event.duration;
			var clippedStart = Math.max(occurrenceStart, weekStart * 1440);
			var clippedEnd = Math.min(occurrenceEnd, weekEnd * 1440);
			if (clippedStart >= clippedEnd) {
				continue;
			}

			for (var absoluteSlot = Math.floor(clippedStart / 30); absoluteSlot < Math.ceil(clippedEnd / 30); absoluteSlot++) {
				var dayIndex = Math.floor(absoluteSlot / 48) - weekStart;
				var slotIndex = absoluteSlot % 48;
				if (dayIndex < 0 || dayIndex > 6) {
					continue;
				}
				if (occupied[slotIndex][dayIndex]) {
					throw new Error('Conflit de planning : plusieurs événements occupent le même créneau de 30 minutes.');
				}
				occupied[slotIndex][dayIndex] = true;
				planImport[slotIndex][dayIndex] = event.text;
				importedCount++;
			}
		}
	});

	if (!importedCount) {
		throw new Error('Aucun événement exploitable pour la semaine ' + week + '.');
	}

	var rawName = String(options.name).trim();
	var nameParts = rawName.split(/\s+--\s+/);
	var holder = nameParts[0].trim();
	var detail = type === 'intervenant' ? (options.profession || nameParts[1] || 'Intervenant') :
		(options.address || nameParts[1] || '');
	if (type === 'domicile' && !detail) {
		var locations = Array.from(new Set(usable.map(function (event) { return event.location; }).filter(Boolean)));
		detail = locations.length === 1 ? locations[0] : '';
	}
	detail = String(detail || '').trim();
	if (!detail) {
		throw new Error(type === 'domicile' ? 'Adresse du domicile manquante (option address ou LOCATION unique requise).' : 'Métier de l’intervenant manquant.');
	}
	if (/[\r\n]/.test(holder) || /[\r\n]/.test(String(detail))) {
		throw new Error('Le nom et les informations du titulaire ne peuvent pas contenir de retour à la ligne.');
	}

	var outputDirectory = path.resolve(options.out);
	if (!fs.statSync(outputDirectory).isDirectory()) {
		throw new Error('Le chemin --out doit désigner un répertoire existant.');
	}
	var typeTag = type === 'intervenant' ? 'Int' : 'Dom';
	var safeName = holder.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/\s+/g, '_');
	if (!safeName) {
		throw new Error('Nom de titulaire invalide.');
	}
	var outputPath = path.join(outputDirectory, 'S' + week + '_' + typeTag + '_' + safeName + '.pla');
	var title = '### ' + holder + ' -- ' + String(detail).replace(/[;\r\n]+/g, ' ').trim();
	var content = [title, DAYS.join(';')].concat(planImport.map(function (row) {
		return row.join(';') + ';';
	})).join('\r\n') + '\r\n';
	fs.writeFileSync(outputPath, content, { encoding: 'utf8', flag: 'wx' });
	return {
		message: 'Import iCalendar réussi : ' + outputPath,
		path: outputPath,
		planImport: planImport
	};
}


function VpfParser() {
	this.planImport = [];
}

VpfParser.prototype.parsePla = function (data) {
	var parsed = parsePla(data);
	this.planImport = parsed.planImport;
	return parsed;
};

VpfParser.prototype.importPla = function (filePath, options) {
	var result = importPla(filePath, options);
	this.planImport = result.planImport;
	return result;
};

VpfParser.prototype.importIcal = function (filePath, options) {
	var result = importIcal(filePath, options);
	this.planImport = result.planImport;
	return result;
};

VpfParser.parsePla = parsePla;
VpfParser.importPla = importPla;
VpfParser.importIcal = importIcal;

module.exports = VpfParser;