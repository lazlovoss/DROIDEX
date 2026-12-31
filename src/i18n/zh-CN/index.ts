import core from './core.json';
import components from './components.json';
import features from './features.json';
import templatesJson from './templates.json';

export const messages: Readonly<Record<string, string>> = {
  ...core,
  ...components,
  ...features,
};

export const templates: Readonly<Record<string, string>> = templatesJson;
