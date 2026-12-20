// How each commissioning state words the venue, the notary's title and the online notarization
// statement on a certificate. Texas follows the Secretary of State samples; Virginia follows the
// Secretary of the Commonwealth's handbook and Code of Virginia section 47.1-16.
const JURISDICTIONS = {
  TX: {
    venue: (place) => `State of Texas\nCounty of ${place}`,
    place: (place) => `${place} County, Texas`,
    title: 'Notary Public, State of Texas',
    numberLabel: 'Commission No.',
    remote: () => 'This notarial act was an online notarization performed by means of audio-video communication.',
    placeHelp: 'County where you perform notarizations',
  },
  VA: {
    venue: (place) => `Commonwealth of Virginia\n${place}`,
    place: (place) => `${place}, Virginia`,
    title: 'Electronic Notary Public, Commonwealth of Virginia',
    numberLabel: 'Registration No.',
    remote: (place) => `This notarial act was performed by remote online notarization by means of audio-video communication. The notary was physically located in ${place}, Virginia.`,
    datePhrase: true,
    placeHelp: 'Virginia city or county where you are physically located, written out, for example City of Richmond or County of Fairfax',
  },
};

const FALLBACK = (name) => ({
  venue: (place) => `State of ${name}\nCounty of ${place}`,
  place: (place) => `${place} County, ${name}`,
  title: `Notary Public, State of ${name}`,
  numberLabel: 'Commission No.',
  remote: () => 'This notarial act was an online notarization performed by means of audio-video communication.',
  placeHelp: 'County where you perform notarizations',
});

export function jurisdiction(state, name) {
  return JURISDICTIONS[state] || FALLBACK(name);
}

export function placeHelp(state) {
  return (JURISDICTIONS[state] || FALLBACK('')).placeHelp;
}
